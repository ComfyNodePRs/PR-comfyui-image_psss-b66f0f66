"""
ComfyUI Image PSSS v2 — 批量图片加载器
兼容 ComfyUI v0.19.x+ / Frontend 1.42+ / Nodes 2.0
支持：本地文件、HTTP/HTTPS URL、Base64 Data URI、拖拽上传、批量上传、粘贴
"""

import os
import io
import re
import hashlib
import urllib.request
import folder_paths
import torch
import numpy as np
from PIL import Image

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

def _load_image_from_path(image_path):
    """从本地路径加载图片"""
    img = Image.open(image_path)
    if img.mode in ("RGBA", "P", "LA", "L"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode == "P":
            img = img.convert("RGBA")
        if img.mode in ("RGBA", "LA"):
            bg.paste(img, mask=img.split()[-1])
            img = bg
        else:
            img = img.convert("RGB")
    else:
        img = img.convert("RGB")
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0).unsqueeze(0)

def _load_image_from_url(url):
    """从 URL 加载图片"""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        }
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    img = Image.open(io.BytesIO(data)).convert("RGB")
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0).unsqueeze(0)

def _load_image_from_base64(data_uri):
    """从 base64 data URI 加载图片"""
    import base64
    if "," in data_uri:
        data_uri = data_uri.split(",", 1)[1]
    img_data = base64.b64decode(data_uri)
    img = Image.open(io.BytesIO(img_data)).convert("RGB")
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0).unsqueeze(0)

def _empty_image():
    """标准空图片张量"""
    return torch.zeros((1, 64, 64, 3), dtype=torch.float32)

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
                "placeholder": "粘贴图片 URL 或 Base64...",
            })

        return {"required": required}

    RETURN_TYPES = tuple(["IMAGE"] * OUTPUT_COUNT)
    RETURN_NAMES = tuple([f"image_{i}" for i in range(1, OUTPUT_COUNT + 1)])
    FUNCTION = "load_images"
    CATEGORY = "image"
    DESCRIPTION = "批量加载图片，每个图片下方可输入 URL"

    # Nodes 2.0 / 新版 ComfyUI 标志：此节点有交互式 UI 元素
    has_intermediate_output = True

    def load_images(self, **kwargs):
        results = []
        for i in range(1, self.OUTPUT_COUNT + 1):
            val = None
            url = str(kwargs.get(f"url_{i}", "") or "").strip()
            if url:
                try:
                    if url.startswith("data:image"):
                        val = _load_image_from_base64(url)
                    elif url.startswith(("http://", "https://")):
                        val = _load_image_from_url(url)
                    elif os.path.isfile(url):
                        val = _load_image_from_path(url)
                except Exception as e:
                    print(f"[MultiImageLoader] URL/Path error {i}: {e}")

            if val is None:
                fname = str(kwargs.get(f"image_{i}", "") or "").strip()
                if fname and fname != "(none)" and fname != "":
                    try:
                        p = folder_paths.get_annotated_filepath(fname)
                        val = _load_image_from_path(p)
                    except Exception as e:
                        print(f"[MultiImageLoader] File error {i}: {e}")

            results.append(val if val is not None else _empty_image())

        return tuple(results)

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        tokens = []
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
                "placeholder": "粘贴图片 URL 或 Base64...",
            })

        return {"required": required}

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
                "placeholder": "粘贴图片 URL 或 Base64...",
            })
        return {"required": required}

    RETURN_TYPES = tuple(["IMAGE"] * OUTPUT_COUNT)
    RETURN_NAMES = tuple([f"image_{i}" for i in range(1, OUTPUT_COUNT + 1)])
    FUNCTION = "load_images"
    CATEGORY = "image"
    DESCRIPTION = "通过 URL 列表批量加载图片"
    has_intermediate_output = True

    def load_images(self, **kwargs):
        results = []
        for i in range(1, self.OUTPUT_COUNT + 1):
            val = None
            url = str(kwargs.get(f"url_{i}", "") or "").strip()
            if url:
                try:
                    if url.startswith("data:image"):
                        val = _load_image_from_base64(url)
                    elif url.startswith(("http://", "https://")):
                        val = _load_image_from_url(url)
                    elif os.path.isfile(url):
                        val = _load_image_from_path(url)
                except Exception as e:
                    print(f"[ImageURLInput] URL/Path error {i}: {e}")
            results.append(val if val is not None else _empty_image())
        return tuple(results)

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        tokens = [str(kwargs.get(f"url_{i}", "")) for i in range(1, cls.OUTPUT_COUNT + 1)]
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
