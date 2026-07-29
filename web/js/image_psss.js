/**
 * ComfyUI Image PSSS v2 — URL 节点样式增强
 * 兼容 ComfyUI v0.19.x+ / Frontend 1.42+ / Nodes 2.0
 */
import { app } from "../../scripts/app.js";

const NODE_NAMES = ["MultiImageLoader", "MultiImageLoaderEx", "ImageURLInput"];
const IS_V2 = !!(app.extensionManager?.toast);

function showToast(severity, summary, detail, life = 3000) {
    if (app.extensionManager?.toast?.add) {
        app.extensionManager.toast.add({ severity, summary, detail, life });
    } else {
        console.log(`[${severity}] ${summary}: ${detail}`);
    }
}

app.registerExtension({
    name: "Comfy.ImagePSSS.v2",

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (!NODE_NAMES.includes(nodeData.name)) return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function() {
            const result = onNodeCreated?.apply(this, arguments);

            requestAnimationFrame(() => {
                if (!this.widgets) return;

                for (let i = 1; i <= 10; i++) {
                    const urlWidget = this.widgets.find(w => w.name === `url_${i}`);
                    if (urlWidget && urlWidget.element) {
                        const el = urlWidget.element;
                        el.style.fontFamily = "'SF Mono', Monaco, 'Cascadia Code', 'Fira Code', monospace";
                        el.style.fontSize = "11px";
                        el.style.padding = "4px 8px";
                        el.style.letterSpacing = "0.3px";
                        el.style.borderRadius = "4px";
                        el.style.background = "var(--comfy-input-bg, #1a1a1a)";
                        el.style.border = "1px solid var(--comfy-input-border, #3a3a3a)";
                        el.style.color = "var(--input-text, #ccc)";
                        el.style.transition = "border-color .2s, box-shadow .2s";
                    }
                }

                // 为 ImageURLInput 节点添加拖拽上传区域
                if (nodeData.name === "ImageURLInput" && !this.__psssEnhanced) {
                    this.__psssEnhanced = true;
                    enhanceURLInputNode(this);
                }
            });

            return result;
        };
    },
});

function enhanceURLInputNode(node) {
    const container = document.createElement("div");
    container.style.cssText = `
        margin-top: 8px; padding: 10px;
        border: 1px dashed var(--comfy-input-border, #444);
        border-radius: 6px;
        background: var(--comfy-menu-bg, #1a1a1a);
        text-align: center;
        color: var(--descrip-text, #666);
        font-size: 11px;
        cursor: pointer;
        transition: border-color .2s, background .2s;
    `;
    container.textContent = "📎 拖拽图片到此处 或 Ctrl+V 粘贴";

    container.addEventListener("dragover", (e) => {
        e.preventDefault();
        container.style.borderColor = "#6af";
        container.style.background = "rgba(100,170,255,0.05)";
    });
    container.addEventListener("dragleave", () => {
        container.style.borderColor = "var(--comfy-input-border, #444)";
        container.style.background = "var(--comfy-menu-bg, #1a1a1a)";
    });
    container.addEventListener("drop", (e) => {
        e.preventDefault();
        container.style.borderColor = "var(--comfy-input-border, #444)";
        container.style.background = "var(--comfy-menu-bg, #1a1a1a)";

        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith("image/"));
        if (files.length === 0) return;

        let startIdx = 0;
        for (let k = 0; k < 10; k++) {
            const w = node.widgets?.find(w => w.name === `url_${k + 1}`);
            if (w && !String(w.value || "").trim()) {
                startIdx = k;
                break;
            }
            startIdx = k + 1;
        }

        files.slice(0, 10 - startIdx).forEach((file, i) => {
            const targetIdx = startIdx + i;
            if (targetIdx >= 10) return;

            const body = new FormData();
            body.append("image", file);
            body.append("subfolder", "");
            body.append("type", "input");

            fetch("/upload/image", { method: "POST", body })
                .then(r => r.json())
                .then(data => {
                    if (data?.name) {
                        const w = node.widgets?.find(w => w.name === `url_${targetIdx + 1}`);
                        if (w) {
                            w.value = data.name;
                            if (w.element) w.element.value = data.name;
                            if (w.callback) w.callback(data.name);
                        }
                        showToast("success", "上传成功", `Slot ${targetIdx + 1}: ${data.name}`);
                    }
                })
                .catch(err => {
                    console.error("[ImagePSSS] drop upload error:", err);
                    showToast("error", "上传失败", err.message || String(err));
                });
        });
    });

    // 粘贴支持
    const pasteHandler = (e) => {
        if (!node.selected) return;
        const items = e.clipboardData?.items;
        if (!items) return;

        const imageItems = Array.from(items).filter(item => item.type.startsWith("image/"));
        if (imageItems.length === 0) return;
        e.preventDefault();

        let startIdx = 0;
        for (let k = 0; k < 10; k++) {
            const w = node.widgets?.find(w => w.name === `url_${k + 1}`);
            if (w && !String(w.value || "").trim()) {
                startIdx = k;
                break;
            }
            startIdx = k + 1;
        }

        imageItems.forEach((item, i) => {
            const targetIdx = startIdx + i;
            if (targetIdx >= 10) return;
            const file = item.getAsFile();
            if (!file) return;

            const body = new FormData();
            body.append("image", file);
            body.append("subfolder", "");
            body.append("type", "input");

            fetch("/upload/image", { method: "POST", body })
                .then(r => r.json())
                .then(data => {
                    if (data?.name) {
                        const w = node.widgets?.find(w => w.name === `url_${targetIdx + 1}`);
                        if (w) {
                            w.value = data.name;
                            if (w.element) w.element.value = data.name;
                            if (w.callback) w.callback(data.name);
                        }
                        showToast("success", "粘贴成功", `Slot ${targetIdx + 1}: ${data.name}`);
                    }
                })
                .catch(err => {
                    console.error("[ImagePSSS] paste upload error:", err);
                    showToast("error", "粘贴失败", err.message || String(err));
                });
        });
    };

    document.addEventListener("paste", pasteHandler);
    node._psssPasteHandler = pasteHandler;

    let target = node.widgetsDom?.parentNode || node._widgetsDom?.parentNode || node.element || node;
    target.appendChild(container);
}
