/**
 * ComfyUI Image PSSS v2 — 前端修复增强版
 * 兼容 ComfyUI v0.19.x+ / Frontend 1.42+ / Nodes 2.0
 * 特性：拖拽上传、拖拽排序、粘贴支持、清空按钮、批量上传、预览
 */
import { app } from "/scripts/app.js";

const TARGETS = ["MultiImageLoader", "MultiImageLoaderEx"];
const IS_V2 = !!(app.extensionManager?.toast);
console.log("[MultiImageLoader] v2 loading... Nodes2.0=" + IS_V2);

// ========== 兼容层工具 ==========
function showToast(severity, summary, detail, life = 3000) {
    if (app.extensionManager?.toast?.add) {
        app.extensionManager.toast.add({ severity, summary, detail, life });
    } else if (app.ui?.toast) {
        app.ui.toast({ severity, summary, detail, life });
    } else {
        console.log(`[${severity}] ${summary}: ${detail}`);
    }
}

function getSetting(key, defaultValue) {
    if (app.extensionManager?.setting?.get) {
        return app.extensionManager.setting.get(key) ?? defaultValue;
    }
    if (app.ui?.settings?.getSettingValue) {
        return app.ui.settings.getSettingValue(key) ?? defaultValue;
    }
    return defaultValue;
}

// ========== CSS 注入 ==========
(function injectCSS() {
    if (document.getElementById("mil-style-v2")) return;
    const style = document.createElement("style");
    style.id = "mil-style-v2";
    style.textContent = `
/* 使用 CSS 变量适配 Nodes 2.0 主题 */
.mil-container {
    margin-top: 6px;
    user-select: none;
    font-family: var(--comfy-font-family, inherit);
}
.mil-row {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 5px;
    padding: 4px 6px;
    background: var(--comfy-menu-bg, #1e1e1e);
    border-radius: 6px;
    border: 1px solid var(--border-color, #333);
    transition: border-color .2s, background .2s;
    position: relative;
}
.mil-row:hover {
    border-color: var(--comfy-input-border, #555);
    background: var(--comfy-input-bg, #222);
}
.mil-row.drag-over {
    border-color: #6af;
    background: rgba(100,170,255,0.08);
}
.mil-row.dragging {
    opacity: 0.5;
    border-style: dashed;
}
.mil-drag-handle {
    flex-shrink: 0;
    width: 16px;
    height: 26px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    color: var(--descrip-text, #666);
    font-size: 12px;
    line-height: 1;
}
.mil-drag-handle:active { cursor: grabbing; }
.mil-mode {
    flex-shrink: 0;
    width: 64px;
    height: 26px;
    font-size: 11px;
    background: var(--comfy-input-bg, #2a2a2a);
    color: var(--input-text, #ccc);
    border: 1px solid var(--comfy-input-border, #444);
    border-radius: 4px;
    cursor: pointer;
    padding: 0 4px;
}
.mil-mode:hover { border-color: var(--comfy-menu-hover, #6af); color: #fff; }
.mil-mode:focus { outline: none; border-color: #6af; }
.mil-input-wrap {
    flex: 1;
    display: flex;
    align-items: center;
    min-width: 0;
    position: relative;
    gap: 4px;
}
.mil-input-wrap input, .mil-input-wrap select {
    width: 100%;
    height: 26px;
    font-size: 12px;
    background: var(--comfy-input-bg, #222);
    color: var(--input-text, #ddd);
    border: 1px solid var(--comfy-input-border, #444);
    border-radius: 4px;
    padding: 0 8px;
    box-sizing: border-box;
    font-family: var(--comfy-font-family, inherit);
}
.mil-input-wrap input:focus, .mil-input-wrap select:focus {
    outline: none;
    border-color: #6af;
    box-shadow: 0 0 4px rgba(100,170,255,.3);
}
.mil-url-input::placeholder { color: #558; font-style: italic; }
.mil-upload-btn {
    flex-shrink: 0;
    height: 26px;
    padding: 0 8px;
    font-size: 11px;
    background: #2a5298;
    color: #fff;
    border: 1px solid #4682b4;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
    transition: background .2s;
}
.mil-upload-btn:hover { background: #3568b0; }
.mil-clear-btn {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    font-size: 14px;
    background: var(--comfy-error-bg, #3a1a1a);
    color: var(--comfy-error-fg, #c66);
    border: 1px solid var(--comfy-error-border, #633);
    border-radius: 4px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background .2s, color .2s;
}
.mil-clear-btn:hover {
    background: var(--comfy-error-bg-hover, #5a2a2a);
    color: var(--comfy-error-fg-hover, #f88);
}
.mil-preview {
    display: none;
    margin-top: 4px;
    text-align: center;
}
.mil-preview img {
    max-width: 100%;
    max-height: 80px;
    object-fit: contain;
    border-radius: 4px;
    border: 1px solid var(--border-color, #444);
    background: #111;
}
.mil-preview span {
    display: block;
    font-size: 9px;
    color: var(--descrip-text, #888);
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.mil-batch-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    padding: 6px 8px;
    background: var(--comfy-menu-bg, #252525);
    border: 1px dashed var(--comfy-input-border, #555);
    border-radius: 5px;
}
.mil-batch-btn {
    flex: 1;
    height: 30px;
    font-size: 12px;
    font-weight: bold;
    background: #1a5c32;
    color: #fff;
    border: 1px solid #2d8c4a;
    border-radius: 4px;
    cursor: pointer;
    transition: background .2s;
}
.mil-batch-btn:hover { background: #207a40; }
.mil-batch-info {
    font-size: 11px;
    color: var(--descrip-text, #aaa);
    white-space: nowrap;
}
.mil-hidden { display: none !important; }
.mil-paste-hint {
    font-size: 10px;
    color: var(--descrip-text, #666);
    text-align: center;
    margin-top: 4px;
    padding: 2px;
}
/* Nodes 2.0 适配：更大的节点内边距 */
.litegraph .node .mil-container {
    padding: 0 2px;
}
`;
    document.head.appendChild(style);
})();

// ========== 注册扩展 ==========
app.registerExtension({
    name: "ComfyUI.MultiImageLoader.v2",

    beforeRegisterNodeDef(nodeType, nodeData) {
        if (!TARGETS.includes(nodeData.name)) return;
        console.log("[MultiImageLoader] register:", nodeData.name);

        const origCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = origCreated?.apply(this, arguments);
            // 延迟构建，兼容 Nodes 2.0 的异步 widget 创建
            const tryBuild = () => {
                if (this.widgets && this.widgets.length > 0) {
                    buildCustomUI(this);
                } else {
                    setTimeout(tryBuild, 50);
                }
            };
            requestAnimationFrame(tryBuild);
            return result;
        };

        const origConf = nodeType.prototype.configure;
        nodeType.prototype.configure = function (info) {
            const result = origConf?.apply(this, arguments);
            const tryRestore = () => {
                if (!this.__milBuilt) {
                    if (this.widgets && this.widgets.length > 0) buildCustomUI(this);
                    else setTimeout(tryRestore, 50);
                } else {
                    restoreWidgetValues(this, info);
                }
            };
            requestAnimationFrame(tryRestore);
            return result;
        };
    },

    loadedGraphNode(node) {
        if (!TARGETS.includes(node.comfyClass)) return;
        if (!node.__milBuilt) {
            const tryBuild = () => {
                if (node.widgets && node.widgets.length > 0) buildCustomUI(node);
                else setTimeout(tryBuild, 100);
            };
            setTimeout(tryBuild, 300);
        }
    },
});

// ========== 构建 UI ==========
function buildCustomUI(node) {
    if (node.__milBuilt || !node.widgets) return;
    node.__milBuilt = true;

    // 收集 widget
    const slots = [];
    for (let i = 0; i < node.widgets.length; i++) {
        const w = node.widgets[i];
        const imgMatch = w.name.match(/^image_(\d+)$/);
        const urlMatch = w.name.match(/^url_(\d+)$/);
        if (imgMatch) {
            const idx = parseInt(imgMatch[1]);
            while (slots.length < idx) slots.push(null);
            slots[idx - 1] = { imgW: w, urlW: null, rowEl: null };
        } else if (urlMatch) {
            const idx = parseInt(urlMatch[1]);
            if (slots[idx - 1]) slots[idx - 1].urlW = w;
        }
    }
    const validSlots = slots.filter(s => s && s.imgW);
    if (validSlots.length === 0) return;

    console.log("[MultiImageLoader] building UI for", validSlots.length, "slots");

    const container = document.createElement("div");
    container.className = "mil-container";

    validSlots.forEach((slot, sIdx) => {
        const row = createSlotRow(node, sIdx + 1, slot.imgW, slot.urlW, validSlots);
        container.appendChild(row);
        slot.rowEl = row;
    });

    const batchBar = createBatchBar(node, validSlots);
    container.appendChild(batchBar);

    const pasteHint = document.createElement("div");
    pasteHint.className = "mil-paste-hint";
    pasteHint.textContent = "💡 拖拽文件到任意行，或 Ctrl+V 粘贴图片";
    container.appendChild(pasteHint);

    insertContainer(node, container);
    hideOriginalWidgets(validSlots);
    setupPasteHandler(node, validSlots);

    console.log("[MultiImageLoader] built", validSlots.length, "slots");
}

// ========== 单行控件 ==========
function createSlotRow(node, idx, imgW, urlW, allSlots) {
    const row = document.createElement("div");
    row.className = "mil-row";
    row.dataset.slotIdx = idx;
    row.draggable = true;

    const dragHandle = document.createElement("div");
    dragHandle.className = "mil-drag-handle";
    dragHandle.textContent = "⋮⋮";
    dragHandle.title = "拖拽排序";
    row.appendChild(dragHandle);

    const modeSel = document.createElement("select");
    modeSel.className = "mil-mode";
    const optFile = document.createElement("option");
    optFile.value = "file"; optFile.textContent = "📁 File";
    const optUrl = document.createElement("option");
    optUrl.value = "url"; optUrl.textContent = "🔗 URL";
    modeSel.appendChild(optFile);
    modeSel.appendChild(optUrl);

    const curUrl = String(urlW?.value || "").trim();
    const hasUrl = curUrl && (curUrl.startsWith("http") || curUrl.startsWith("data:image"));
    modeSel.value = hasUrl ? "url" : "file";

    const fileWrap = document.createElement("div");
    fileWrap.className = "mil-input-wrap mil-file-wrap";

    const fileSel = document.createElement("select");
    fileSel.className = "mil-file-sel";
    fillComboOptions(fileSel, imgW);
    fileSel.value = imgW.value || "(none)";
    fileSel.addEventListener("change", () => {
        imgW.value = fileSel.value;
        updatePreview(idx, imgW.value, null, previewArea);
        if (imgW.callback) imgW.callback(fileSel.value);
    });

    const upBtn = document.createElement("button");
    upBtn.className = "mil-upload-btn";
    upBtn.textContent = "↑";
    upBtn.title = "上传图片";
    upBtn.addEventListener("click", () => {
        triggerSingleUpload(node, idx, imgW, fileSel, previewArea);
    });

    fileWrap.appendChild(fileSel);
    fileWrap.appendChild(upBtn);

    const urlWrap = document.createElement("div");
    urlWrap.className = "mil-input-wrap mil-url-wrap";
    urlWrap.style.display = "none";

    const urlInput = document.createElement("input");
    urlInput.className = "mil-url-input";
    urlInput.type = "text";
    urlInput.placeholder = "https://... 或粘贴图片地址";
    urlInput.value = curUrl;
    urlInput.addEventListener("input", () => {
        urlW.value = urlInput.value;
        if (urlW.callback) urlW.callback(urlInput.value);
    });
    urlInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            urlW.value = urlInput.value;
            if (urlW.callback) urlW.callback(urlInput.value);
        }
    });

    urlWrap.appendChild(urlInput);

    const previewArea = document.createElement("div");
    previewArea.className = "mil-preview";
    previewArea.id = "mil-preview-" + idx;
    initPreview(idx, imgW.value, curUrl, previewArea);

    const clearBtn = document.createElement("button");
    clearBtn.className = "mil-clear-btn";
    clearBtn.textContent = "×";
    clearBtn.title = "清空此槽位";
    clearBtn.addEventListener("click", () => {
        imgW.value = "(none)";
        urlW.value = "";
        fileSel.value = "(none)";
        urlInput.value = "";
        modeSel.value = "file";
        fileWrap.style.display = "flex";
        urlWrap.style.display = "none";
        updatePreview(idx, null, null, previewArea);
        if (imgW.callback) imgW.callback("(none)");
        if (urlW.callback) urlW.callback("");
    });

    row.appendChild(modeSel);
    row.appendChild(fileWrap);
    row.appendChild(urlWrap);
    row.appendChild(clearBtn);
    row.appendChild(previewArea);

    modeSel.addEventListener("change", () => {
        if (modeSel.value === "file") {
            fileWrap.style.display = "flex";
            urlWrap.style.display = "none";
        } else {
            fileWrap.style.display = "none";
            urlWrap.style.display = "flex";
        }
    });

    if (modeSel.value === "url") {
        fileWrap.style.display = "none";
        urlWrap.style.display = "flex";
    } else {
        urlWrap.style.display = "none";
    }

    // 拖拽上传
    row.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        row.classList.add("drag-over");
    });
    row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
    row.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        row.classList.remove("drag-over");
        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith("image/"));
        if (files.length > 0) {
            uploadFileToComfy(node, files[0], idx - 1).then(result => {
                imgW.value = result.filename;
                urlW.value = "";
                fileSel.value = result.filename;
                modeSel.value = "file";
                fileWrap.style.display = "flex";
                urlWrap.style.display = "none";
                updatePreview(idx, result.filename, "", previewArea);
                if (imgW.callback) imgW.callback(result.filename);
                showToast("success", "上传成功", `Slot ${idx}: ${result.filename}`);
            }).catch(err => {
                console.error("[MultiImage] drop upload error:", err);
                showToast("error", "上传失败", err.message || String(err));
            });
        }
    });

    setupDragSort(row, allSlots, node);
    return row;
}

// ========== 拖拽排序 ==========
function setupDragSort(row, allSlots, node) {
    let draggedSlot = null;

    row.addEventListener("dragstart", (e) => {
        draggedSlot = allSlots.find(s => s.rowEl === row);
        row.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setDragImage(row, 0, 0); } catch (_) {}
    });

    row.addEventListener("dragend", () => {
        row.classList.remove("dragging");
        document.querySelectorAll(".mil-row").forEach(r => r.classList.remove("drag-over"));
        draggedSlot = null;
    });

    row.addEventListener("dragover", (e) => {
        if (!draggedSlot) return;
        e.preventDefault();
        const targetSlot = allSlots.find(s => s.rowEl === row);
        if (!targetSlot || targetSlot === draggedSlot) return;

        const dragIdx = allSlots.indexOf(draggedSlot);
        const targetIdx = allSlots.indexOf(targetSlot);

        const tempImg = draggedSlot.imgW.value;
        const tempUrl = draggedSlot.urlW.value;
        draggedSlot.imgW.value = targetSlot.imgW.value;
        draggedSlot.urlW.value = targetSlot.urlW.value;
        targetSlot.imgW.value = tempImg;
        targetSlot.urlW.value = tempUrl;

        if (draggedSlot.imgW.callback) draggedSlot.imgW.callback(draggedSlot.imgW.value);
        if (targetSlot.imgW.callback) targetSlot.imgW.callback(targetSlot.imgW.value);
        if (draggedSlot.urlW.callback) draggedSlot.urlW.callback(draggedSlot.urlW.value);
        if (targetSlot.urlW.callback) targetSlot.urlW.callback(targetSlot.urlW.value);

        refreshSlotUI(allSlots[dragIdx], dragIdx + 1);
        refreshSlotUI(allSlots[targetIdx], targetIdx + 1);
    });
}

function refreshSlotUI(slot, idx) {
    if (!slot.rowEl) return;
    const fileSel = slot.rowEl.querySelector(".mil-file-sel");
    const urlInput = slot.rowEl.querySelector(".mil-url-input");
    const modeSel = slot.rowEl.querySelector(".mil-mode");
    const previewArea = slot.rowEl.querySelector(".mil-preview");
    const fileWrap = slot.rowEl.querySelector(".mil-file-wrap");
    const urlWrap = slot.rowEl.querySelector(".mil-url-wrap");

    if (fileSel) fileSel.value = slot.imgW.value || "(none)";
    if (urlInput) urlInput.value = slot.urlW.value || "";

    if (modeSel) {
        const hasUrl = slot.urlW && String(slot.urlW.value || "").trim().startsWith("http");
        modeSel.value = hasUrl ? "url" : "file";
        if (hasUrl) {
            fileWrap.style.display = "none";
            urlWrap.style.display = "flex";
        } else {
            fileWrap.style.display = "flex";
            urlWrap.style.display = "none";
        }
    }

    if (previewArea) {
        updatePreview(idx, slot.imgW.value, slot.urlW.value || "", previewArea);
    }
}

// ========== 批量上传栏 ==========
function createBatchBar(node, slots) {
    const bar = document.createElement("div");
    bar.className = "mil-batch-bar";

    const btn = document.createElement("button");
    btn.className = "mil-batch-btn";
    btn.textContent = "📁 批量上传图片 (可多选)";
    bar.appendChild(btn);

    const info = document.createElement("span");
    info.className = "mil-batch-info";
    info.textContent = "将按顺序填入空位";
    bar.appendChild(info);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.multiple = true;
    fileInput.accept = "image/*";
    fileInput.style.display = "none";

    btn.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        let startIdx = 0;
        for (let k = 0; k < slots.length; k++) {
            const sv = String(slots[k].imgW.value || "").trim();
            const uv = String(slots[k].urlW.value || "").trim();
            if ((sv === "" || sv === "(none)") && !uv.startsWith("http")) {
                startIdx = k;
                break;
            }
            startIdx = k + 1;
        }
        if (startIdx >= slots.length) startIdx = slots.length - 1;

        const queue = files.slice(0, slots.length - startIdx);
        info.textContent = "正在上传 " + queue.length + " 张...";

        let uploaded = 0;
        let failed = 0;

        queue.forEach((file, qi) => {
            const targetIdx = startIdx + qi;
            if (targetIdx >= slots.length) return;

            uploadFileToComfy(node, file, targetIdx)
                .then(result => {
                    const slot = slots[result.idx];
                    slot.imgW.value = result.filename;
                    slot.urlW.value = "";
                    refreshSlotUI(slot, result.idx + 1);
                    uploaded++;
                    info.textContent = "已上传 " + uploaded + "/" + queue.length;
                    if (uploaded + failed === queue.length) {
                        setTimeout(() => { info.textContent = "✅ 完成!"; }, 500);
                        setTimeout(() => { info.textContent = "将按顺序填入空位"; }, 3000);
                    }
                })
                .catch(err => {
                    console.error("[MultiImage] batch upload error:", err);
                    failed++;
                    info.textContent = "❌ 第 " + (uploaded + failed) + " 张失败";
                });
        });

        fileInput.value = "";
    });

    bar.appendChild(fileInput);
    return bar;
}

// ========== 粘贴支持 ==========
function setupPasteHandler(node, slots) {
    const handler = (e) => {
        if (!node.selected) return;
        const items = e.clipboardData?.items;
        if (!items) return;

        const imageItems = Array.from(items).filter(item => item.type.startsWith("image/"));
        if (imageItems.length === 0) return;
        e.preventDefault();

        let startIdx = 0;
        for (let k = 0; k < slots.length; k++) {
            const sv = String(slots[k].imgW.value || "").trim();
            const uv = String(slots[k].urlW.value || "").trim();
            if ((sv === "" || sv === "(none)") && !uv.startsWith("http")) {
                startIdx = k;
                break;
            }
            startIdx = k + 1;
        }

        imageItems.forEach((item, i) => {
            const targetIdx = startIdx + i;
            if (targetIdx >= slots.length) return;
            const file = item.getAsFile();
            if (!file) return;
            uploadFileToComfy(node, file, targetIdx)
                .then(result => {
                    const slot = slots[result.idx];
                    slot.imgW.value = result.filename;
                    slot.urlW.value = "";
                    refreshSlotUI(slot, result.idx + 1);
                    showToast("success", "粘贴上传成功", `Slot ${result.idx + 1}: ${result.filename}`);
                })
                .catch(err => {
                    console.error("[MultiImage] paste upload error:", err);
                    showToast("error", "粘贴上传失败", err.message || String(err));
                });
        });
    };

    document.addEventListener("paste", handler);
    node._milPasteHandler = handler;
}

// ========== 单文件上传 ==========
function triggerSingleUpload(node, idx, imgW, selectEl, previewArea) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.style.display = "none";
    document.body.appendChild(input);

    input.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) {
            document.body.removeChild(input);
            return;
        }
        uploadFileToComfy(node, file, idx - 1)
            .then(result => {
                imgW.value = result.filename;
                selectEl.value = result.filename;
                updatePreview(idx, result.filename, "", previewArea);
                document.body.removeChild(input);
                showToast("success", "上传成功", result.filename);
            })
            .catch(err => {
                showToast("error", "上传失败", err.message || String(err));
                document.body.removeChild(input);
            });
    });

    input.click();
}

// ========== 上传文件到 ComfyUI ==========
function uploadFileToComfy(node, file, slotIndex) {
    return new Promise((resolve, reject) => {
        const body = new FormData();
        body.append("image", file);
        body.append("subfolder", "");
        body.append("type", "input");

        fetch("/upload/image", {
            method: "POST",
            body: body
        })
        .then(resp => resp.json())
        .then(data => {
            if (data && data.name) {
                resolve({ idx: slotIndex, filename: data.name });
            } else {
                reject(new Error(data?.error || "未知错误"));
            }
        })
        .catch(reject);
    });
}

// ========== 预览相关 ==========
function initPreview(idx, fname, urlVal, area) {
    updatePreview(idx, fname, urlVal, area);
}

function updatePreview(idx, fname, urlVal, area) {
    fname = String(fname || "");
    urlVal = String(urlVal || "");

    const isFile = fname && fname !== "(none)";
    const isUrl = urlVal.startsWith("http") || urlVal.startsWith("data:image");

    if (!isFile && !isUrl) {
        area.style.display = "none";
        return;
    }

    area.style.display = "block";
    area.innerHTML = "";

    const img = document.createElement("img");
    img.alt = "preview " + idx;
    img.onerror = function () {
        this.style.display = "none";
        area.innerHTML = "<span style='color:#a66'>无法加载预览</span>";
    };

    const sp = document.createElement("span");

    if (isUrl) {
        img.src = urlVal;
        sp.textContent = "URL #" + idx;
    } else {
        const viewUrl = "/view?filename=" + encodeURIComponent(fname) + "&type=input&subfolder=";
        img.src = viewUrl;
        sp.textContent = fname;
    }

    area.appendChild(img);
    area.appendChild(sp);
}

// ========== 填充 combo 选项 ==========
function fillComboOptions(selectEl, imgWidget) {
    selectEl.innerHTML = "";
    if (imgWidget.options && imgWidget.options.values) {
        for (let j = 0; j < imgWidget.options.values.length; j++) {
            const opt = document.createElement("option");
            opt.value = imgWidget.options.values[j];
            opt.textContent = imgWidget.options.values[j];
            selectEl.appendChild(opt);
        }
    } else {
        const opt = document.createElement("option");
        opt.value = "(none)";
        opt.textContent = "(none)";
        selectEl.appendChild(opt);
    }
}

// ========== 隐藏原始 widget 元素 ==========
function hideOriginalWidgets(slots) {
    slots.forEach(slot => {
        try {
            if (slot.imgW?.element) {
                slot.imgW.element.classList.add("mil-hidden");
                slot.imgW.element.style.display = "none";
            }
            if (slot.urlW?.element) {
                slot.urlW.element.classList.add("mil-hidden");
                slot.urlW.element.style.display = "none";
            }
            if (slot.imgW?.labelElement) {
                slot.imgW.labelElement.classList.add("mil-hidden");
                slot.imgW.labelElement.style.display = "none";
            }
            if (slot.urlW?.labelElement) {
                slot.urlW.labelElement.classList.add("mil-hidden");
                slot.urlW.labelElement.style.display = "none";
            }
        } catch (e) { /* ignore */ }
    });
}

// ========== 插入容器到节点 DOM ==========
function insertContainer(node, container) {
    let target = null;
    // 新版 ComfyUI (v0.19+)
    if (node.widgetsDom?.parentNode) {
        target = node.widgetsDom.parentNode;
    } else if (node._widgetsDom?.parentNode) {
        target = node._widgetsDom.parentNode;
    }
    // Nodes 2.0 可能使用不同的结构
    if (!target && node.element) {
        target = node.element;
    }
    if (!target) {
        target = node;
    }
    target.appendChild(container);
    node._milContainer = container;
}

// ========== 配置恢复时刷新值 ==========
function restoreWidgetValues(node, info) {
    if (!info?.widgets_values) return;
    const container = node._milContainer;
    if (!container) return;

    setTimeout(() => {
        const rows = container.querySelectorAll(".mil-row");
        rows.forEach((row, idx) => {
            const fileSel = row.querySelector(".mil-file-sel");
            const urlInp = row.querySelector(".mil-url-input");
            const modeSel = row.querySelector(".mil-mode");
            const fileWrap = row.querySelector(".mil-file-wrap");
            const urlWrap = row.querySelector(".mil-url-wrap");
            const prevArea = row.querySelector(".mil-preview");

            const imgWName = "image_" + (idx + 1);
            const urlWName = "url_" + (idx + 1);
            const imgW = findWidget(node, imgWName);
            const urlW = findWidget(node, urlWName);

            if (fileSel && imgW) fileSel.value = imgW.value || "(none)";
            if (urlInp && urlW) urlInp.value = urlW.value || "";

            if (modeSel) {
                const hasUrl = urlW && String(urlW.value || "").trim().startsWith("http");
                modeSel.value = hasUrl ? "url" : "file";
                if (hasUrl) {
                    fileWrap.style.display = "none";
                    urlWrap.style.display = "flex";
                } else {
                    fileWrap.style.display = "flex";
                    urlWrap.style.display = "none";
                }
            }

            if (prevArea && imgW && urlW) {
                updatePreview(idx + 1, imgW.value, urlW.value, prevArea);
            }
        });
    }, 150);
}

function findWidget(node, name) {
    if (!node.widgets) return null;
    for (let i = 0; i < node.widgets.length; i++) {
        if (node.widgets[i].name === name) return node.widgets[i];
    }
    return null;
}

console.log("[MultiImageLoader] v2 loaded OK (ComfyUI 2.0 compatible)");
