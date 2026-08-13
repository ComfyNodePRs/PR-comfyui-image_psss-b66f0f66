"""
ComfyUI Image PSSS v2.1 — 批量图片加载器（黑图修复版）
兼容 ComfyUI v0.19.x+ / Frontend 1.42+ / Nodes 2.0
支持：本地文件、HTTP/HTTPS URL、Base64 Data URI、拖拽上传、批量上传、粘贴

v2.1 修复：
- 修复 URL 加载失败（链接过期/404/超时/HTML 错误页）时静默输出黑图的问题：
  现在默认抛出带详细原因的错误（节点变红提示），也可切换为占位图模式
- URL 加载增加状态码 / Content-Type 校验、自动重试、更长超时
- 修复 16-bit 灰度 PNG（mode I / I;16）转换后颜色异常（全黑/全白）的问题
- 修复 EXIF 方向导致的图片旋转问题
- ImageURLInput 节点的 url 输入现在支持直接填 input 目录中的文件名
  （修复拖拽/粘贴上传后输出黑图的问题）
- 空槽位行为不变：未填写任何内容时输出 64x64 黑图（ComfyUI 惯例）
"""

import os
import io
import re
import ssl
import time
import base64
import hashlib
import urllib.request
import urllib.error
import folder_paths
import torch
import numpy as np
from PIL import Image, ImageOps

# ========== 常量 ==========

_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
_URL_TIMEOUT = 60          # 单次请求超时（秒）
_URL_RETRIES = 2           # 失败后的重试次数
_RETRY_DELAY = 1.5         # 重试间隔（秒）

ON_ERROR_RAISE = "报错提示 (推荐)"
ON_ERROR_PLACEHOLDER = "输出占位图"
_ON_ERROR_MODES = [ON_ERROR_RAISE, ON_ERROR_PLACEHOLDER]


class ImageLoadError(RuntimeError):
    """图片加载失败（携带对用户友好的中文原因）"""
    pass


# ========== 工具函数 ==========

def _get_input_dir():
    """兼容新旧版 ComfyUI 的 input 目录获取"""
    try:
        paths = folder_paths.get_folder_paths("input")
        if paths:
            return paths[0]
    except Exception:
        pass
    try:
        return folder_paths.get_input_directory()
    except Exception:
        pass
    return os.path.join(os.getcwd(), "input")


def _pil_to_tensor(img):
    """PIL 图片 -> ComfyUI IMAGE 张量 [1,H,W,3] float32 0~1

    修复点：
    - EXIF 方向校正（exif_transpose）
    - 16-bit 灰度（I / I;16 / I;16B）按 65535 归一化，避免直接 convert 溢出成黑/白图
    - numpy 数组 .copy()，避免只读数组警告
    """
    img = ImageOps.exif_transpose(img)

    # 16-bit / 32-bit 整型灰度：先按位深归一化再转 RGB
    if img.mode in ("I;16", "I;16B", "I;16L", "I"):
        arr = np.array(img).astype(np.float32)
        maxv = float(arr.max()) if arr.size else 0.0
        # 位深归一化：优先按 65535，其次按实际最大值兜底
        scale = 65535.0 if maxv > 255.0 else 255.0
        if maxv <= 0.0:
            scale = 1.0
        arr = np.clip(arr / scale, 0.0, 1.0)
        rgb = np.stack([arr, arr, arr], axis=-1)
        return torch.from_numpy(rgb.copy()).unsqueeze(0)

    if img.mode in ("RGBA", "P", "LA"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode == "P":
            img = img.convert("RGBA")
        if img.mode in ("RGBA", "LA"):
            bg.paste(img, mask=img.split()[-1])
            img = bg
        else:
            img = img.convert("RGB")
    elif img.mode != "RGB":
        img = img.convert("RGB")

    arr = np.array(img).astype(np.float32) / 255.0
    return torch.from_numpy(arr.copy()).unsqueeze(0)


def _load_image_from_path(image_path):
    """从本地路径加载图片"""
    if not os.path.isfile(image_path):
        raise ImageLoadError(f"本地文件不存在: {image_path}")
    try:
        with Image.open(image_path) as img:
            img.load()
            return _pil_to_tensor(img)
    except ImageLoadError:
        raise
    except Exception as e:
        raise ImageLoadError(f"无法解码图片文件 '{os.path.basename(image_path)}': {e}")


def _fetch_url_bytes(url):
    """下载 URL，带状态码校验和自动重试。返回 (data, content_type)"""
    headers = {
        "User-Agent": _UA,
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    }
    last_err = None
    for attempt in range(_URL_RETRIES + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            ctx = ssl.create_default_context()
            with urllib.request.urlopen(req, timeout=_URL_TIMEOUT, context=ctx) as resp:
                status = getattr(resp, "status", 200) or 200
                ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                data = resp.read()

            if status >= 400:
                hint = ""
                if status == 404:
                    hint = "（文件可能已过期或被删除，临时图床链接尤其常见）"
                elif status == 403:
                    hint = "（服务器拒绝访问，可能需要登录或有防盗链）"
                raise ImageLoadError(f"HTTP {status} {hint}".strip())
            if not data:
                raise ImageLoadError("服务器返回了空内容")
            return data, ctype

        except ImageLoadError:
            raise
        except urllib.error.HTTPError as e:
            # urllib 对部分状态码走异常分支
            hint = "（文件可能已过期或被删除，临时图床链接尤其常见）" if e.code == 404 else ""
            raise ImageLoadError(f"HTTP {e.code} {hint}".strip())
        except urllib.error.URLError as e:
            last_err = f"网络错误: {e.reason}"
        except ssl.SSLError as e:
            last_err = f"SSL 证书错误: {e}"
        except OSError as e:
            # 含 socket.timeout / TimeoutError（均为 OSError 子类）
            last_err = f"连接超时或中断: {e}"
        except Exception as e:
            last_err = f"{type(e).__name__}: {e}"

        if attempt < _URL_RETRIES:
            time.sleep(_RETRY_DELAY)

    raise ImageLoadError(f"下载失败（已重试 {_URL_RETRIES} 次）: {last_err}")


def _load_image_from_url(url):
    """从 URL 加载图片，失败时抛出带详细原因的 ImageLoadError"""
    data, ctype = _fetch_url_bytes(url)

    # 明显的非图片内容（如 404 HTML 错误页）提前给出友好提示
    head = data[:256].lstrip().lower()
    if ctype and not ctype.startswith("image/") and "octet-stream" not in ctype:
        raise ImageLoadError(
            f"URL 返回的不是图片（Content-Type: {ctype}，{len(data)} 字节）。"
            "链接可能已过期、需要登录，或指向的是网页而非图片文件。"
        )
    if head.startswith((b"<!doctype html", b"<html", b"<?xml")):
        raise ImageLoadError(
            "URL 返回的是 HTML 网页而不是图片。链接可能已过期或被防盗链拦截。"
        )

    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as e:
        raise ImageLoadError(
            f"无法解码图片数据（Content-Type: {ctype or '未知'}，{len(data)} 字节）: {e}"
        )
    return _pil_to_tensor(img)


def _load_image_from_base64(data_uri):
    """从 base64 data URI 加载图片"""
    if "," in data_uri:
        data_uri = data_uri.split(",", 1)[1]
    try:
        img_data = base64.b64decode(data_uri, validate=False)
    except Exception as e:
        raise ImageLoadError(f"Base64 解码失败: {e}")
    try:
        img = Image.open(io.BytesIO(img_data))
        img.load()
    except Exception as e:
        raise ImageLoadError(f"Base64 数据不是有效图片: {e}")
    return _pil_to_tensor(img)


def _load_image_from_value(value):
    """统一入口：自动识别 data URI / URL / 绝对路径 / input 目录文件名

    返回 (tensor, None)；失败抛出 ImageLoadError。
    value 为空时返回 (None, None)，表示空槽位。
    """
    value = (value or "").strip()
    if not value or value == "(none)":
        return None

    if value.startswith("data:image"):
        return _load_image_from_base64(value)
    if value.startswith(("http://", "https://")):
        return _load_image_from_url(value)
    if os.path.isfile(value):
        return _load_image_from_path(value)

    # 裸文件名（拖拽/粘贴上传到 input 目录后写入的值）
    try:
        annotated = folder_paths.get_annotated_filepath(value)
        if annotated and os.path.isfile(annotated):
            return _load_image_from_path(annotated)
    except Exception:
        pass
    p = os.path.join(_get_input_dir(), value)
    if os.path.isfile(p):
        return _load_image_from_path(p)

    raise ImageLoadError(
        f"无法识别的输入: '{value[:80]}'。"
        "应为 http(s):// 图片链接、data:image Base64、本地绝对路径或 input 目录中的文件名。"
    )


def _empty_image():
    """空槽位输出：64x64 黑图（ComfyUI 惯例，表示“未提供图片”）"""
    return torch.zeros((1, 64, 64, 3), dtype=torch.float32)


def _error_placeholder():
    """加载失败占位图：64x64 品红色，与空槽位黑图明显区分"""
    img = torch.zeros((1, 64, 64, 3), dtype=torch.float32)
    img[..., 0] = 1.0   # R
    img[..., 2] = 1.0   # B
    return img


def _handle_slot(tag, i, value, on_error, results):
    """加载单个槽位，按 on_error 策略处理失败"""
    try:
        val = _load_image_from_value(value)
        results.append(val if val is not None else _empty_image())
    except ImageLoadError as e:
        msg = f"[{tag}] Slot {i} 加载失败: {e}"
        if on_error == ON_ERROR_PLACEHOLDER:
            print(msg + "（已输出品红占位图）")
            results.append(_error_placeholder())
        else:
            # 抛出错误：节点变红并显示具体原因，不再静默黑图
            raise ImageLoadError(msg)


# ========== 节点定义 ==========

class MultiImageLoader:
    """多图片加载器 - 5输出版本"""
    OUTPUT_COUNT = 5

    @classmethod
    def INPUT_TYPES(cls):
        inp = _get_input_dir()
        try:
            files = sorted(f for f in os.listdir(inp) if os.path.isfile(os.path.join(inp, f)))
        except Exception:
            files = []
        opts = ["(none)"] + files

        required = {}
        for i in range(1, cls.OUTPUT_COUNT + 1):
            required[f"image_{i}"] = (opts, {"image_upload": True})
            required[f"url_{i}"] = ("STRING", {
                "default": "",
                "multiline": False,
                "placeholder": "粘贴图片 URL / Base64 / 文件名...",
            })

        return {
            "required": required,
            "optional": {
                "on_error": (_ON_ERROR_MODES, {
                    "default": ON_ERROR_RAISE,
                    "tooltip": "加载失败时：报错提示（节点变红显示原因）或输出品红占位图",
                }),
            },
        }

    RETURN_TYPES = tuple(["IMAGE"] * OUTPUT_COUNT)
    RETURN_NAMES = tuple([f"image_{i}" for i in range(1, OUTPUT_COUNT + 1)])
    FUNCTION = "load_images"
    CATEGORY = "image"
    DESCRIPTION = "批量加载图片，每个图片下方可输入 URL；失败时默认报错提示原因"

    # Nodes 2.0 / 新版 ComfyUI 标志：此节点有交互式 UI 元素
    has_intermediate_output = True

    def load_images(self, on_error=ON_ERROR_RAISE, **kwargs):
        results = []
        for i in range(1, self.OUTPUT_COUNT + 1):
            url = str(kwargs.get(f"url_{i}", "") or "").strip()
            fname = str(kwargs.get(f"image_{i}", "") or "").strip()

            # URL 优先，其次文件
            value = url if url else fname
            _handle_slot("MultiImageLoader", i, value, on_error, results)

        return tuple(results)

    @classmethod
    def IS_CHANGED(cls, on_error=ON_ERROR_RAISE, **kwargs):
        tokens = [on_error]
        for i in range(1, cls.OUTPUT_COUNT + 1):
            tokens.append(str(kwargs.get(f"image_{i}", "")))
            tokens.append(str(kwargs.get(f"url_{i}", "")))
        return hashlib.md5("|".join(tokens).encode()).hexdigest()

    @classmethod
    def VALIDATE_INPUTS(cls, **kwargs):
        for i in range(1, cls.OUTPUT_COUNT + 1):
            fname = str(kwargs.get(f"image_{i}", "") or "").strip()
            url = str(kwargs.get(f"url_{i}", "") or "").strip()
            if fname and fname != "(none)" and not url:
                try:
                    folder_paths.get_annotated_filepath(fname)
                except Exception:
                    return f"Slot {i}: 文件 '{fname}' 不存在或无法访问"
        return True


class MultiImageLoaderEx(MultiImageLoader):
    """多图片加载器 - 10输出扩展版本"""
    OUTPUT_COUNT = 10

    RETURN_TYPES = tuple(["IMAGE"] * 10)
    RETURN_NAMES = tuple([f"image_{i}" for i in range(1, 11)])


class ImageURLInput:
    """纯 URL 图片输入节点"""
    OUTPUT_COUNT = 10

    @classmethod
    def INPUT_TYPES(cls):
        required = {}
        for i in range(1, cls.OUTPUT_COUNT + 1):
            required[f"url_{i}"] = ("STRING", {
                "default": "",
                "multiline": False,
                "placeholder": "粘贴图片 URL / Base64 / 文件名...",
            })
        return {
            "required": required,
            "optional": {
                "on_error": (_ON_ERROR_MODES, {
                    "default": ON_ERROR_RAISE,
                    "tooltip": "加载失败时：报错提示（节点变红显示原因）或输出品红占位图",
                }),
            },
        }

    RETURN_TYPES = tuple(["IMAGE"] * OUTPUT_COUNT)
    RETURN_NAMES = tuple([f"image_{i}" for i in range(1, OUTPUT_COUNT + 1)])
    FUNCTION = "load_images"
    CATEGORY = "image"
    DESCRIPTION = "通过 URL 列表批量加载图片；失败时默认报错提示原因"
    has_intermediate_output = True

    def load_images(self, on_error=ON_ERROR_RAISE, **kwargs):
        results = []
        for i in range(1, self.OUTPUT_COUNT + 1):
            url = str(kwargs.get(f"url_{i}", "") or "").strip()
            _handle_slot("ImageURLInput", i, url, on_error, results)
        return tuple(results)

    @classmethod
    def IS_CHANGED(cls, on_error=ON_ERROR_RAISE, **kwargs):
        tokens = [on_error] + [str(kwargs.get(f"url_{i}", "")) for i in range(1, cls.OUTPUT_COUNT + 1)]
        return hashlib.md5("|".join(tokens).encode()).hexdigest()

    @classmethod
    def VALIDATE_INPUTS(cls, **kwargs):
        return True


# ========== 节点注册 ==========
NODE_CLASS_MAPPINGS = {
    "MultiImageLoader": MultiImageLoader,
    "MultiImageLoaderEx": MultiImageLoaderEx,
    "ImageURLInput": ImageURLInput,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MultiImageLoader": "📂 Load Image (Multi 5)",
    "MultiImageLoaderEx": "📂 Load Image (Multi 10)",
    "ImageURLInput": "🔗 Load Image from URLs",
}
