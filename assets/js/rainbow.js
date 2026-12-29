// standalone:rainbow/assets/js/field-group.js
var documents = /* @__PURE__ */ new WeakSet();
function revealFieldFocus(control) {
  const group = control?.closest?.("details.field-group[open]");
  const header = group?.querySelector(":scope > .field-group-header");
  if (!header || header.contains(control)) return;
  const view = control.ownerDocument.defaultView;
  if (view.getComputedStyle(header).position !== "sticky") return;
  let scroller = group.parentElement;
  while (scroller && !(/auto|scroll|hidden/.test(view.getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
  scroller ||= control.ownerDocument.scrollingElement;
  const input = control.getBoundingClientRect(), heading = header.getBoundingClientRect();
  if (input.top < heading.bottom && input.bottom > heading.top) {
    const gap = parseFloat(view.getComputedStyle(header).paddingBottom) || 0;
    scroller.scrollTop -= heading.bottom - input.top + gap;
  }
}
function initFieldGroups(doc = document) {
  if (documents.has(doc)) return;
  documents.add(doc);
  doc.addEventListener("focusin", (event) => {
    const control = event.target;
    queueMicrotask(() => {
      if (doc.activeElement === control) revealFieldFocus(control);
    });
  });
}

// standalone:rainbow/assets/js/action-preflight.js
function focusControl(control) {
  if (!control?.isConnected || control.matches(":disabled")) return false;
  const doc = control.ownerDocument;
  for (const dialog of doc.querySelectorAll("dialog[open]")) if (!dialog.contains(control)) dialog.close();
  for (let parent = control.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches("details")) parent.open = true;
    if (parent.matches('[role="tabpanel"]') && parent.hidden) {
      const tab = [...doc.querySelectorAll('[role="tab"][aria-controls]')].find((tab2) => tab2.getAttribute("aria-controls") === parent.id);
      tab?.click();
    }
  }
  queueMicrotask(() => {
    if (!control.isConnected || control.matches(":disabled")) return;
    const active = doc.activeElement, preserve = (event) => event.stopImmediatePropagation();
    const guard = active !== control && active?.matches("input,textarea,select,[contenteditable]");
    if (guard) active.addEventListener("blur", preserve, { capture: true, once: true });
    try {
      control.focus();
      revealFieldFocus(doc.activeElement);
    } finally {
      if (guard) active.removeEventListener("blur", preserve, true);
    }
  });
  return true;
}
function focusInvalid(root = document) {
  const control = root?.querySelector('input[aria-invalid="true"]:not(:disabled),textarea[aria-invalid="true"]:not(:disabled),select[aria-invalid="true"]:not(:disabled)');
  return focusControl(control);
}
function prepareAction(validate, { root = () => document } = {}) {
  const valid = validate();
  if (typeof valid !== "boolean") throw new TypeError("Action validation must return a boolean.");
  if (valid) return true;
  queueMicrotask(() => focusInvalid(typeof root === "function" ? root() : root));
  return false;
}

// standalone:rainbow/assets/js/aspect-ratios.js
var aspectRatios = Object.freeze(["1:1", "2:3", "3:4", "4:3", "4:5", "9:16", "16:9"]);

// standalone:rainbow/assets/js/browser-database.js
var DatabaseError = class extends Error {
  constructor(code, cause) {
    super(`Browser storage: ${code}`, { cause });
    this.name = "DatabaseError";
    this.code = code;
  }
};
var databaseError = (error) => error?.code && typeof error.code === "string" ? error : new DatabaseError(error?.name === "QuotaExceededError" ? "quota" : error?.name === "AbortError" ? "aborted" : "unavailable", error);
function openBrowserDatabase({ name, version = 1, upgrade, indexedDB = globalThis.indexedDB, signal, existingOnly = false } = {}) {
  return new Promise((resolve, reject) => {
    let request, settled = false;
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const abort = () => {
      try {
        request?.transaction?.abort();
      } catch {
      }
      fail(signal.reason || new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    try {
      if (!indexedDB) throw new DatabaseError("unavailable");
      request = existingOnly ? indexedDB.open(name) : indexedDB.open(name, version);
    } catch (error) {
      fail(databaseError(error));
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    request.onupgradeneeded = (event) => {
      if (settled) {
        request.transaction.abort();
        return;
      }
      if (existingOnly) {
        request.transaction.abort();
        fail(new DatabaseError("missing"));
        return;
      }
      try {
        upgrade?.(request.result, event.oldVersion, request.transaction);
      } catch (error) {
        request.transaction.abort();
        fail(databaseError(error));
      }
    };
    request.onblocked = () => fail(new DatabaseError("blocked"));
    request.onerror = () => fail(databaseError(request.error));
    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      cleanup();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
async function openExistingBrowserDatabase(options) {
  try {
    return await openBrowserDatabase({ ...options, existingOnly: true });
  } catch (error) {
    if (error.code === "missing") return null;
    throw error;
  }
}
function transactionDone(transaction, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal?.removeEventListener("abort", abort);
      transaction.removeEventListener("complete", complete);
      transaction.removeEventListener("abort", failed);
    };
    const complete = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(signal?.aborted ? signal.reason : databaseError(transaction.error || new DOMException("Transaction aborted", "AbortError")));
    };
    const abort = () => {
      try {
        transaction.abort();
      } catch {
      }
      failed();
    };
    transaction.addEventListener("complete", complete, { once: true });
    transaction.addEventListener("abort", failed, { once: true });
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}
async function storageCapacity(storage = globalThis.navigator?.storage) {
  const [estimate, persistent] = await Promise.all([storage?.estimate?.() || {}, storage?.persisted?.() || false]);
  return { usage: estimate.usage ?? null, quota: estimate.quota ?? null, persistent, canPersist: typeof storage?.persist === "function" };
}
async function retainBrowserStorage({ storage = globalThis.navigator?.storage, permissions = globalThis.navigator?.permissions } = {}) {
  try {
    if (await storage?.persisted?.()) return true;
    if (!storage?.persist || !permissions?.query) return false;
    const permission = await permissions.query({ name: "persistent-storage" });
    return permission.state === "granted" ? Boolean(await storage.persist()) : false;
  } catch {
    return false;
  }
}

// standalone:rainbow/assets/js/browser-storage.js
(() => {
  if (globalThis.RainbowStorage) return;
  const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  class StorageError extends Error {
    constructor(code, cause) {
      super(`Browser storage: ${code}`, { cause });
      this.name = "StorageError";
      this.code = code;
    }
  }
  function create({ scope, name, version = 1, validate = () => true, legacy = [], conflict = "replace", storage = () => globalThis.localStorage }) {
    if (![scope, name].every((value) => /^[a-z0-9-]+$/.test(value)) || !Number.isSafeInteger(version) || version < 1) throw new TypeError("Invalid storage contract");
    const key = `rainbow:${scope}:${name}`;
    const previousKey = `rds:${scope}:${name}`;
    let blocked = null, protectedData = false, lastRaw, lastPreviousRaw;
    const backend = () => typeof storage === "function" ? storage() : storage;
    const check = (data) => {
      try {
        if (data === void 0 || !validate(data)) throw new StorageError("invalid-data");
        return data;
      } catch (cause) {
        throw cause instanceof StorageError ? cause : new StorageError("invalid-data", cause);
      }
    };
    function read() {
      try {
        const source = backend(), raw = source.getItem(key);
        const previousRaw = raw === null ? source.getItem(previousKey) : null;
        if (raw !== null || previousRaw !== null) {
          const value = JSON.parse(raw ?? previousRaw);
          const format = raw === null ? "rds-browser-storage" : "rainbow-browser-storage";
          if (!object(value) || value.format !== format || value.scope !== scope || value.name !== name) throw new StorageError("invalid-record");
          if (value.version !== 1 || value.schemaVersion !== version) throw new StorageError("unsupported-version");
          const data = check(value.data);
          blocked = null;
          lastRaw = raw;
          lastPreviousRaw = previousRaw;
          return data;
        }
        for (const entry of legacy) {
          const previous = source.getItem(entry.key);
          if (previous !== null) {
            const data = check(entry.decode ? entry.decode(previous) : JSON.parse(previous));
            blocked = null;
            lastRaw = raw;
            lastPreviousRaw = previousRaw;
            return data;
          }
        }
        blocked = null;
        lastRaw = raw;
        lastPreviousRaw = previousRaw;
        return null;
      } catch (cause) {
        blocked = cause instanceof StorageError ? cause : new StorageError(cause instanceof SyntaxError ? "invalid-json" : "unavailable", cause);
        throw blocked;
      }
    }
    function write(data, { replace = false } = {}) {
      try {
        if (!replace && protectedData) throw new StorageError("invalid-data");
        const source = backend(), current = source.getItem(key);
        if (!replace && conflict === "reject" && lastRaw !== void 0 && current !== lastRaw) throw new StorageError("conflict");
        if (!replace && conflict === "reject" && lastRaw === null && lastPreviousRaw !== void 0 && source.getItem(previousKey) !== lastPreviousRaw) throw new StorageError("conflict");
        if (!replace && (lastRaw === void 0 || current !== lastRaw || blocked)) read();
        check(data);
        const value = { format: "rainbow-browser-storage", version: 1, scope, name, schemaVersion: version, data };
        const raw = JSON.stringify(value);
        if (current !== raw) source.setItem(key, raw);
        lastRaw = raw;
        blocked = null;
        protectedData = false;
        return data;
      } catch (cause) {
        const error = cause instanceof StorageError ? cause : new StorageError(cause?.name === "QuotaExceededError" ? "quota" : "unavailable", cause);
        if (globalThis.document && typeof globalThis.CustomEvent === "function") globalThis.dispatchEvent(new CustomEvent("rainbow-storage-error", { detail: { key, scope, name, code: error.code } }));
        throw error;
      }
    }
    return Object.freeze({ key, read, write, protect: () => {
      protectedData = true;
    }, matches: (event) => event.key === null || event.key === key || event.key === previousKey || legacy.some((entry) => entry.key === event.key) });
  }
  const language = (options) => create({ scope: "shared", name: "language", validate: (value) => ["ko", "en"].includes(value), legacy: [{ key: "generator-language", decode: (value) => value }, { key: "mockup-generator-language-2.0.0", decode: (value) => value }], ...options });
  globalThis.RainbowStorage = Object.freeze({ create, language, StorageError });
})();

// standalone:rainbow/assets/js/upload-limit.js
var DEFAULT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
function uploadSizeError(files, maxBytes = DEFAULT_UPLOAD_MAX_BYTES) {
  const file = files.find((file2) => file2.size > maxBytes);
  if (!file) return null;
  return { key: "{name}: 파일당 최대 {limit}입니다.", params: { name: file.name, limit: uploadLimitLabel(maxBytes) } };
}
function uploadLimitLabel(maxBytes) {
  const unit = maxBytes >= 1024 ** 3 ? "GiB" : maxBytes >= 1024 ** 2 ? "MiB" : maxBytes >= 1024 ? "KiB" : "B";
  return `${Number((maxBytes / { GiB: 1024 ** 3, MiB: 1024 ** 2, KiB: 1024, B: 1 }[unit]).toFixed(2))} ${unit}`;
}

// standalone:rainbow/assets/js/css-length.js
function cssLength(element, name, fallback) {
  const view = element.ownerDocument.defaultView, style = view.getComputedStyle(element);
  const value = style.getPropertyValue(name).trim() || style.getPropertyValue(fallback).trim();
  const simple = value.match(/^(-?[\d.]+)(px|rem|em)$/);
  if (simple) {
    const scale = simple[2] === "rem" ? parseFloat(view.getComputedStyle(element.ownerDocument.documentElement).fontSize) : simple[2] === "em" ? parseFloat(style.fontSize) : 1;
    return Math.max(0, Number(simple[1]) * scale);
  }
  const probe = element.ownerDocument.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;display:block;box-sizing:content-box;padding:0;border:0;min-width:0;max-width:none;height:0;";
  probe.style.width = `var(${name},var(${fallback}))`;
  element.append(probe);
  const pixels = parseFloat(view.getComputedStyle(probe).width);
  probe.remove();
  return Number.isFinite(pixels) ? Math.max(0, pixels) : 0;
}

// standalone:rainbow/assets/js/feedback-controls.js
import { ref as ref2, onMounted, onUnmounted, nextTick, watch } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";

// standalone:rainbow/assets/js/locale-ui.js
import { ref, onScopeDispose, inject } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";

// standalone:rainbow/assets/js/translations.js
var en = {
"주파수 생성기": "频率发生器",
"입력 내용을 확인하세요.": "检查输入。",
"파일을 다시 선택하세요.": "再次选择该文件。",
"목록을 다시 불러오세요.": "再次加载列表。",
"지원하는 파일 형식을 선택하세요.": "选择支持的文件格式。",
"원본 파일을 다시 선택하세요.": "再次选择原始文件。",
"작업 파일에 원본 파일이 없습니다.": "工作文件缺少原始文件。",
"올바른 PDF 파일을 선택하세요.": "选择有效的 PDF 文件。",
"복사됨": "已复制",
"자동 저장을 사용할 수 없습니다. 작업 파일로 저장해주세요.": "自动保存不可用。请将您的工作保存到文件中。",
"기준선 표시": "显示指南",
"미리보기에만 적용됩니다.": "仅适用于预览。",
"작업 파일을 읽고 있습니다.": "读取工作文件。",
"줄 높이": "线高",
"공통 컨트롤": "共享控件",
"컨트롤 글자 크기": "控制字体大小",
"계산 결과": "计算结果",
"기준값": "参考值",
"기준값의 두 배를 표시합니다. 결과는 직접 편집하지 않습니다.": "显示两倍参考值。结果不可直接编辑。",
"예시": "例子",
"생성기를 계속 준비하고 있습니다. 잠시 기다려주세요.": "发电机仍在准备中。请稍等。",
"환경 설정": "偏好设置",
"작업 파일": "工程文件",
"작업 파일 저장": "保存工作文件",
"작업 파일 불러오기": "打开工作文件",
"지원하지 않는 입력 글자체 옵션입니다.": "不支持的输入字体选项。",
"패널 탭": "面板选项卡",
"작업 파일 준비가 지연되고 있습니다. 다시 시도해주세요.": "项目准备时间太长。请再试一次。",
"진행 중인 작업을 마친 뒤 다시 시도해주세요.": "请先完成当前操作，然后再重试。",
"입력 중인 값을 적용하거나 취소해주세요.": "首先应用或取消未完成的编辑。",
"생성기를 준비하지 못했습니다. 새로 고침해주세요.": "无法准备发电机。请重新加载页面。",
"작업 전체를 교체합니다. 적용 후 되돌릴 수 있습니다.": "替换整个项目。您可以撤消更改。",
"모든 장면·설정·이미지를 프리셋으로 바꿀까요? 되돌리기로 복원할 수 있습니다.": "用此预设替换所有场景、设置和图像？您可以撤消更改。",
"프리셋 정보를 확인해주세요.": "检查预设信息。",
"프리셋을 불러오지 못했습니다. 다시 시도해주세요.": "无法加载预设。请再试一次。",
"프리셋 불러오기가 중단되었습니다. 다시 시도해주세요.": "加载预设被中断。请再试一次。",
"프리셋을 적용했습니다.": "应用预设。",
"브라우저에 환경 설정을 저장하지 못했습니다. 현재 화면에는 적용됩니다.": "无法在此浏览器中保存首选项。它们仍然适用于当前页面。",
"설정을 자동 복원하지 못했습니다. 기본 설정으로 시작합니다.": "无法恢复设置。从默认值开始。",
"지원하지 않는 작업 파일 버전입니다.": "不支持此项目文件版本。",
"작업 파일의 설정 값이나 범위를 확인해주세요.": "检查项目文件设置和允许的范围。",
"파일에 저장된 책·포스터 탭만 교체하며 다른 탭은 유지합니다. 불러온 뒤 되돌릴 수 있습니다. 최대 200MiB.": "仅替换文件中指定的书籍或海报选项卡。另一个选项卡保持不变。您可以撤消打开文件的操作。最大 200MiB。",
"전체 장면·설정·이미지·사용 중인 추가 글자체를 교체합니다. 불러온 뒤 되돌릴 수 있습니다. 최대 25MiB.": "替换所有场景、设置、图像和选定的自定义字体。您可以撤消打开文件的操作。最大 25MiB。",
"파일당 최대 크기": "每个文件的最大大小",
"최대 {limit}": "最大{limit}",
"{name}: 파일당 최대 {limit}입니다.": "{name}：每个文件的限制为 {limit}。",
"작업 파일 읽기가 지연되고 있습니다. 다시 시도해주세요.": "读取项目文件超时。请再试一次。",
"올바른 JSON 작업 파일을 선택해주세요.": "选择有效的 JSON 项目文件。",
"작업 파일의 형식을 확인해주세요.": "检查项目文件格式。",
"작업 파일 용량 제한을 넘었습니다.": "项目文件超出大小限制。",
"빈 작업 파일은 불러올 수 없습니다.": "无法打开空项目文件。",
"시작 화면 예시": "启动画面示例",
"시작 화면 보기": "显示启动屏幕",
"준비 완료 시험": "测试准备情况",
"준비가 완료되었습니다.": "准备好。",
"예시 안에서만 화면을 덮습니다. 실제 앱은 최소 1초 동안 표시하며, 5초 후에는 준비 중 안내를 표시하고 계속 기다립니다.": "覆盖层仅涵盖此示例。应用程序显示它至少一秒钟；五秒钟后，他们会显示准备信息并继续等待。",
"알림": "通知",
"대화상자 너비": "对话框宽度",
"넓게": "宽的",
"화면 너비에 맞춤": "适合视口",
"대화상자 열기": "打开对话框",
"알림 열기": "开放通知",
"내용 확인": "评论内容",
"내용을 확인한 뒤 작업을 계속할 수 있습니다.": "查看此消息，然后继续您的工作。",
"읽는 내용은 dialog-content에, 설정은 field-group에 둡니다.": "使用dialog-content 读取内容，使用field-group 进行设置。",
"너비가 커져도 화면 가장자리 여백과 본문 내부 스크롤을 유지합니다.": "所有宽度都保留视口装订线并仅滚动对话框主体。",
"삭제": "删除",
"시스템": "系统",
"선택 보조 글자": "选定的辅助文本",
"호버 보조 글자": "将鼠标悬停在辅助文本上",
"위험 동작 글자": "危险动作文本",
"위험 동작 호버 글자": "危险行动悬停文本",
"Flex 배치": "弹性布局",
"버튼 너비": "按钮宽度",
"축소 · 기본": "适合·默认",
"확장": "充满",
"되돌리기": "撤销",
"아이콘만": "仅图标",
"편집 이력": "编辑历史记录",
"내보내기 배경": "出口背景",
"내보내기 마우스 올림": "导出悬停",
"내보내기 글자": "导出文本",
"30px 컨트롤": "30像素控制",
"선택 버튼 마우스 올림": "选定的按钮悬停",
"내보내기 미리보기": "导出预览",
"미리보기 위치": "预览位置",
"알림 종류": "通知类型",
"토스트 표시": "显示吐司",
"모두 닫기": "全部驳回",
"한 번에 하나만 표시하고 새 알림으로 교체합니다. 닫기 버튼은 없습니다. 일반 알림은 5초 후 사라지고, 오류·주의는 생성기에서 해제할 때까지 유지됩니다. 마우스를 올리면 시간을 멈춥니다.": "一次敬一杯；新的通知取代了它。没有关闭按钮。一般通知5秒后消失；警告和错误会一直保留，直到生成器清除它们为止。计时器在悬停时暂停。",
"정지": "停止",
"재생 시간": "播放时间",
"모드": "模式",
"비활성화": "残疾人",
"경과 시간": "经过时间",
"시작 대기": "开始",
"무작위 재생": "随机播放",
"색상 견본": "色样",
"엔진 없는 상태 시험입니다. 시간은 자동으로 흐르지 않습니다.": "没有发动机的状态样本。时间不会自动前进。",
"화면 모드·언어·작업 관리 설정은 패널 헤더에서 엽니다.": "从面板标题打开外观、语言和项目管理设置。",
"추가 한도": "物品限制",
"현재 장면 저장": "保存当前场景",
"적용 후 반영": "申请更新",
"초안은 적용할 때만 결과에 반영됩니다. Escape 또는 취소로 되돌립니다.": "草稿仅在应用时更新结果。按“退出”或“取消”即可恢复。",
"그룹 선택": "分组选择",
"확정값": "承诺价值",
"미적용": "未应用",
"변경 내용을 적용하거나 취소하세요.": "应用或取消您的更改。",
"슬라이더": "滑块",
"트랙 높이": "轨道高度",
"슬라이더 트랙": "滑块轨道",
"내보내기": "导出",
"현재 설정으로 내보낼 형식을 선택하세요.": "选择使用当前设置导出的格式。",
"이미지 맞춤": "图像拟合",
"색상 형식 선택 표시": "显示颜色格式选择器",
"색상 입력의 formatSelect는 불리언이어야 합니다.": "颜色格式选择必须是布尔值。",
"두 단계 토큰": "两个代币级别",
"개별 컴포넌트": "单独的组件",
"공통 컴포넌트": "共享组件",
"공통 컨트롤 높이": "共享控制高度",
"컴포넌트": "成分",
"아주 작게": "特小号",
"아주 작은 컨트롤": "超小型控制",
"강조 위 글자": "文字重音",
"입력 경계": "输入边界",
"지원하지 않는 입력 경계 옵션입니다.": "不支持的输入边界选项。",
"작은 값 ≤ 기본값 ≤ 큰 값 순서를 유지하세요.": "保持小≤中≤大值。",
"테마의 RDS 기준 버전이 다릅니다. 원래 버전에서 확인하세요.": "该主题使用不同的 RDS 基线。在原始版本中检查一下。",
"이전 테마를 현재 RDS 기준으로 가져왔습니다. 저장하지 않은 기본값은 현재 기준을 사용합니다.": "将旧主题导入到当前 RDS 基线中。未指定的默认值使用当前基线。",
"라벨 역할": "标签角色",
"입력: 12px": "输入：12 像素",
"버튼: 12px": "按钮：12 像素",
"크기·터치 규칙": "尺寸/触摸规则",
"컨트롤 역할": "控制角色",
"포커스 / 면": "焦点/表面",
"포커스 / 배경": "焦点/画布",
"입력 경계 / 면": "输入边界/表面",
"입력 경계 / 배경": "输入边界/画布",
"선택 표시 / 면": "选择标记/表面",
"설정과 실제 적용값": "配置和应用的值",
"전역 설정": "全局设置",
"실제 표시": "渲染值",
"적용 범위": "范围",
"바로 위 견본에서 측정한 값입니다. 개별 옵션과 패널·터치 규칙이 전역 설정보다 우선할 수 있습니다.": "从上面的预览测量。组件选项和面板/触摸规则可以覆盖全局设置。",
"기준": "目标",
"실제 내용 비교": "真实内容示例",
"검토용 기준": "候选基线",
"긴 내용과 실제 입력을 함께 확인합니다. 견본의 변경은 작업에 저장되지 않습니다.": "尝试真实的输入和长内容。示例更改不会保存在您的工作中。",
"빈 입력과 오류": "空输入和错误",
"범위 밖의 숫자를 입력한 뒤 Enter로 확인하거나 Escape로 취소해보세요.": "输入超出范围的数字，然后按 Enter 确认或按 Escape 取消。",
"긴 파일명과 교체 실패": "文件名长且替换失败",
"실패 시험": "测试失败",
"많은 선택지와 표": "许多选项和一张桌子",
"텍스트 파일을 읽지 못했습니다. 1MB 이하의 MD 또는 TXT 파일을 선택하세요. 이전 파일은 그대로 유지됩니다.": "无法读取文本文件。选择 1MB 以下的 MD 或 TXT 文件。先前的文件将被保留。",
"시스템 산세리프": "无衬线系统",
"고정폭": "等宽字体",
"토큰 컨트롤러": "令牌控制器",
"변경 {count}개": "{count} 更改",
"이 화면과 카탈로그에만 적용하는 테마 초안입니다. 유효한 변경값을 이 브라우저에 자동 저장합니다.": "仅适用于基础知识和目录的主题草案。有效的更改会自动保存在此浏览器中。",
"테마 비교": "比较主题",
"기본값": "默认值",
"수정값": "草稿",
"수정됨": "修改的",
"화면 모드": "外貌",
"색상 형식": "颜色格式",
"전체 초기화": "全部重置",
"기본값을 보고 있습니다. 수정값으로 돌아가면 계속 조절할 수 있습니다.": "显示默认值。返回草稿继续编辑。",
"주요 색상": "主要颜色",
"배경": "帆布",
"면": "表面",
"보조 글자": "静音文本",
"강조": "口音",
"색상 선택": "颜色选择器",
"모서리와 여백": "半径和间距",
"기본 모서리": "默认半径",
"큰 모서리": "大半径",
"작은 간격": "间隙小",
"기본 안쪽 여백": "默认填充",
"요소 간격": "元件间隙",
"패널 여백": "面板填充",
"컨트롤과 아이콘": "控件和图标",
"작은 컨트롤": "小控制",
"기본 컨트롤": "默认控制",
"중간 컨트롤": "中等控制",
"큰 컨트롤·터치 영역": "大型控制/触摸目标",
"작은 아이콘": "小图标",
"기본 아이콘": "中等图标",
"큰 아이콘": "大图标",
"글자체와 행간": "字体和行高",
"UI 글자체": "用户界面字体",
"기본 굵기": "正常体重",
"중간 굵기": "中等重量",
"강조 굵기": "粗体重量",
"본문 행간": "读取行高",
"상태 색상": "状态颜色",
"옅은 면": "微妙的表面",
"경계선": "边界",
"링크": "关联",
"정보 배경": "信息背景",
"성공 글자": "成功文本",
"성공 배경": "成功背景",
"성공 마우스 올림": "成功悬停",
"주의 글자": "警告文字",
"주의 배경": "警告背景",
"오류 글자": "错误文本",
"오류 배경": "错误背景",
"용도별 연결": "角色参考",
"기본 토큰의 연결을 바꿉니다. 초기화하면 원래 연결로 돌아갑니다.": "更改角色的基本令牌。重置恢复其原始参考。",
"컨트롤 모서리": "控制半径",
"대화상자 모서리": "对话半径",
"컨트롤 좌우 여백": "控制水平填充",
"컨트롤 내부 간격": "控制间隙",
"컨트롤 아이콘": "控制图标",
"입력 글자 크기": "输入文字大小",
"본문 글자 크기": "正文文字大小",
"제목 글자 크기": "标题文字大小",
"컴포넌트 미리보기": "组件预览",
"라벨": "标签",
"미리보기": "预览",
"버튼": "按钮",
"저장": "节省",
"설명은 기본 12px, 버튼은 14px입니다.": "描述默认为 12px；按钮是 14px。",
"오류 메시지를 확인하세요.": "检查此错误消息。",
"글자 / 면": "文字/表面",
"보조 글자 / 면": "静音文本/表面",
"글자 / 배경": "文字/画布",
"글자 / 강조": "文字/口音",
"오류 글자 / 배경": "错误文本/背景",
"성공 글자 / 배경": "成功文字/背景",
"주의 글자 / 배경": "警告文字/背景",
"대비 확인": "检查对比度",
"대비는 현재 색상 쌍의 계산값입니다. 실제 포커스와 상태도 아래 견본에서 확인하세요.": "比率是根据当前颜色对计算的。另请检查以下示例中的实际焦点和状态。",
"테마 가져오기·내보내기": "导入/导出主题",
"JSON 가져오기": "导入 JSON",
"내보내기 형식": "导出格式",
"적용 지침": "指示",
"파일 저장": "下载",
"복사": "复制",
"변경한 값만 내보냅니다. 기본값 비교 중에도 저장한 수정값을 내보냅니다.": "仅导出更改。导出始终使用保存的草稿，包括在比较默认值时。",
"내보낼 내용": "导出内容",
"입력 오류가 있습니다. 마지막 유효한 값이 적용됩니다. 수정하거나 Escape로 되돌리세요.": "输入无效。仍应用最后一个有效值。更正它或按 Esc 键恢复。",
"테마를 내보냈습니다.": "主题已导出。",
"테마를 불러왔습니다.": "主题已导入。",
"테마 파일은 100KB 이하여야 합니다.": "主题文件必须为 100KB 或更小。",
"복사했습니다.": "已复制。",
"복사하지 못했습니다. 아래 내용을 선택하거나 파일로 저장하세요.": "无法复制。选择下面的文本或下载文件。",
"RDS 테마 JSON을 선택하세요.": "选择 RDS 主题 JSON 文件。",
"지원하지 않는 토큰 값입니다.": "不支持的令牌值。",
"허용 범위와 단위를 확인하세요.": "检查允许的范围和增量。",
"저장된 테마를 읽지 못했습니다. 기본값으로 시작합니다.": "无法读取保存的主题。从默认值开始。",
"브라우저에 저장하지 못했습니다. JSON으로 내보내세요.": "无法在此浏览器中保存。导出为 JSON。",
"다른 창의 테마를 읽지 못했습니다. 현재 초안을 유지합니다.": "无法从另一个选项卡读取主题。保留此草稿。",
"RDS 테마 적용 지침": "RDS主题说明",
  'components.css 다음에 아래 CSS를 불러오세요. 기본 토큰 파일은 유지합니다. data-color-mode="light" 또는 "dark"로 모드를 선택합니다. 토큰 간 참조, 패널의 12·14px 글자, 버튼 14px, radius-full 999px을 유지하세요. 테마는 작업 데이터와 출력물에 포함하지 않습니다. 시스템 모드는 browser-storage.js와 appearance.js를 순서대로 읽고 GeneratorAppearance.set(\'system\')으로 선택합니다.': `Load the CSS below after components.css, keeping the source token file. Select a mode with data-color-mode="light" or "dark". Preserve token references, 12/14px panel text, 14px buttons, radius-full at 999px. Keep themes separate from project data and artwork exports. For System mode, load browser-storage.js followed by appearance.js and call GeneratorAppearance.set('system').`,
"컴포넌트를 불러오지 못했습니다.": "无法加载组件。",
"컴포넌트 불러오는 중": "加载组件",
"여러 파일": "多个文件",
"원본 비교": "比较",
"지원하지 않는 textarea 옵션입니다.": "不支持的文本区域选项。",
"spellcheck는 불리언이어야 합니다.": "拼写检查必须是布尔值。",
"높이 채우기": "填充高度",
"선택 GID": "选定的GID",
"글리프 선택": "选择字形",
"누르는 동안 원본 비교": "按住对比原来的",
"값 연결": "链接值",
"기본값 사용": "使用默认值",
"값 설정": "价值模式",
"직접 지정": "定制值",
"적용값": "有效值",
"미기록": "未记录",
"기본값으로 복원": "恢复默认值",
"생성기별 옵션 시험": "发电机选项",
"이 견본의 값은 현재 작업과 별도로 시험합니다.": "这些例子与当前的工作是分开的。",
"글자체 표시": "文字样式",
"일반": "纯文本",
"코드": "代码",
"줄바꿈 표시": "换行",
"줄바꿈": "裹",
"가로 스크롤": "横向滚动",
"맞춤법 검사": "拼写检查",
"기본 크기": "默认尺寸",
"0.5 단위로 변경": "使用 0.5 步长",
"원본 선택": "货源选择",
"원본 A": "来源A",
"원본 B": "来源B",
"원본 B 제거": "删除源 B",
"지원하지 않는 형식": "不支持的格式",
"현재 원본에서 사용할 수 없습니다.": "此来源不可用。",
"선택 항목 내용": "所选项目内容",
"새 문서": "新文件",
"여러 파일 선택": "选择文件",
"이미지와 텍스트 파일을 개별적으로 읽습니다. 실패한 교체는 이전 파일을 유지합니다.": "图像和文本文件是单独读取的。失败的替换保留以前的文件。",
"원본 값": "来源价值",
"추가 정보": "附加信息",
"행 선택 사용": "启用行选择",
"페이지당 행": "每页行数",
"행 삽입": "插入行",
"선택 ID": "选定的ID",
"원본": "原来的",
"누르기 해제, Escape, 포커스 이탈로 현재 화면에 돌아옵니다.": "释放、退出或失去焦点可恢复当前视图。",
"정렬 방향": "排序方向",
"오름차순": "升序",
"내림차순": "降序",
"배치": "布局",
"다운로드": "下载",
"표": "桌子",
"본문 크기 조절": "调整文本区域大小",
"세로 조절": "垂直的",
"조절 안 함 · 기본": "无·默认",
"조절 안 함": "没有任何",
"textarea의 resize는 vertical 또는 none이어야 합니다.": "文本区域调整大小必须是垂直的或无。",
"표가 넓으면 표 영역만 가로로 스크롤합니다. 영역에 포커스를 두고 방향키로도 이동할 수 있습니다.": "宽桌子在自己的区域内滚动。使用箭头键聚焦要滚动的区域。",
"출력 파일 예시": "输出文件示例",
"합계": "全部的",
"파일 크기": "文件大小",
"라벨 크기": "标签尺寸",
"지원하지 않는 라벨 크기입니다.": "不支持的标签尺寸。",
"입력 아이콘 이름은 문자열이어야 합니다.": "输入图标名称必须是字符串。",
"텍스트 입력의 clearable은 불리언이어야 합니다.": "可清除的文本输入必须是布尔值。",
"버튼 상태": "按钮状态",
"버튼 종류": "按钮变体",
"조용한 버튼": "安静的",
"주의 동작": "危险",
"예시 확인": "检查示例",
"문구만, 왼쪽 아이콘, 오른쪽 아이콘, 아이콘만 있는 버튼입니다. 처리 중은 표시 예시입니다.": "仅文本、前导图标、尾随图标和仅图标。忙碌是一个显示示例。",
"{label} 지우기": "清除{标签}",
"아이콘 입력": "图标输入",
"아이콘 입력 지우기": "清除图标输入",
"기초 값과 용도별 값": "基础值和角色值",
"기초 값은 수치와 색을 정의하고, 용도별 값은 사용 위치를 정합니다. 현재 화면 모드의 연결을 보여줍니다.": "基值定义尺寸和颜色；角色值定义了它们的使用位置。连接反映当前颜色模式。",
"토큰 찾기": "查找代币",
"토큰 연결": "令牌连接",
"기초 값": "基础值",
"용도별 값": "角色价值",
"현재 값": "当前值",
"사용처": "用法",
"컨트롤": "控制",
"글자": "版式",
"한 줄 UI 문구": "单行 UI 文本",
"다음 줄의 기준선": "下一行的基线",
"설명은 길어지면 줄을 바꾸며 전체 내용을 보여줍니다.": "描述换行以显示其完整内容。",
"본문은 편안하게 읽을 수 있는 행간을 사용합니다.": "正文使用舒适的行间距。",
"숫자 자리 맞춤": "对齐的数字",
"최종_글꼴_전체_글리프_검토용_아주_긴_파일_이름_2026.otf": "Final_font_all_glyphs_review_very_long_filename_2026.otf",
"전체 파일명": "完整文件名",
"파일을 읽을 수 없습니다. 원본 파일과 형식을 확인한 뒤 다시 선택하세요.": "无法读取文件。检查来源和格式，然后再次选择。",
"Tab으로 이동하거나 입력을 선택해 실제 포커스를 비교하세요.": "使用 Tab 或选择一个输入来比较实际焦点。",
"바탕": "帆布",
"선택된 면": "选定的表面",
"바탕 포커스": "画布焦点",
"패널 포커스": "面板焦点",
"선택된 면 포커스": "选定的表面焦点",
"포커스 확인": "检查焦点",
"선은 구분이 필요할 때만 사용합니다. 포커스는 키보드 위치를 보여줍니다.": "仅在需要分隔的地方使用线条。焦点显示键盘位置。",
"면의 색으로 영역을 구분합니다.": "表面颜色分隔区域。",
"목록 열기": "打开列表",
"모달 열기": "打开模态",
"목록은 패널 위에, 모달은 화면 위에 표시됩니다.": "列表出现在面板上；模态出现在页面上。",
"면과 겹침": "表面和层",
"배경 가림과 포커스 이동을 확인하세요. Esc로 닫을 수 있습니다.": "检查背景和焦点移动。按 Esc 关闭。",
"모달 입력": "模态输入",
"배치 예시 너비": "布局示例宽度",
"너비는 예시입니다. 실제 패널은 제품 설정과 남은 공간을 따릅니다.": "这些宽度是示例。真实面板遵循产品设置和可用空间。",
"공간이 좁으면 라벨이 위로 이동합니다.": "当空间有限时，标签会移动到输入上方。",
"가로 배치": "内嵌行",
"가로 스크롤 표": "可滚动表格",
"버튼 행은 줄을 바꾸고, 넓은 표는 안에서 스크롤합니다.": "按钮行换行；宽桌子在其区域内滚动。",
"마우스 올림": "徘徊",
"키보드 포커스": "键盘焦点",
"선택됨": "已选择",
"마우스를 올리거나 Tab으로 이동하면 실제 상태가 표시됩니다. 오류와 처리 중은 표시 예시입니다.": "将鼠标悬停或使用 Tab 查看真实状态。错误行和繁忙行是显示示例。",
"컨트롤 상태 비교": "控制状态对比",
"오류 예시: 값을 확인하세요. 입력한 내용은 유지됩니다.": "错误示例：检查值。您的输入将被保留。",
"확인 횟수: {count}": "确认信息：{count}",
"선과 포커스 두께": "边框和焦点宽度",
"행간과 텍스트": "行高和文字",
"선과 포커스": "边界和焦点",
"배치와 좁은 화면": "布局和窄屏幕",
"길이는 1rem = 16px 기준으로 rem과 px을 함께 표시합니다.": "长度同时显示 rem 和 px，使用 1rem = 16px。",
"전체 글리프": "所有字形",
"폰트 파일을 선택하면 모든 글리프를 볼 수 있습니다.": "选择一个字体文件以浏览其所有字形。",
"글리프 읽는 중": "阅读字形",
"{count}개 글리프": "{count} 字形",
"글리프를 읽을 수 없습니다. 다른 폰트 파일을 선택하세요.": "无法读取字形。选择另一个字体文件。",
"이전 글리프를 유지합니다.": "以前的字形被保留。",
"글리프 검색": "查找字形",
"문자, U+코드, 이름, GID": "字符、U+代码、名称、GID",
"글리프 페이지": "字形页面",
"선택한 글리프": "选定的字形",
"유니코드 없음": "无统​​一码",
"이름 없음": "未命名",
"전진 폭": "前进宽度",
"윤곽 없음": "无轮廓",
"읽기 오류": "读取错误",
"처음": "第一的",
"마지막": "最后的",
"텍스트 입력 꾸밈": "文本输入词缀",
"제목 입력의 앞뒤 표시만 바뀝니다. 입력값과 출력에는 포함되지 않습니다.": "仅标题输入的前缀和后缀发生变化。它们被排除在其价值和产出之外。",
"기본은 둘 다 없음입니다. 앞뒤 표시는 입력값에 포함되지 않습니다.": "默认情况下两者都不存在。输入值中不包括词缀。",
"본문 오류": "无效的身体",
"본문 읽기 전용": "只读正文",
"본문 비활성": "身体残疾",
"선택 오류": "选择无效",
"입력한 초안은 유지합니다.": "草案被保留。",
"선택하고 복사할 수 있습니다.": "您可以选择并复制此文本。",
"항목을 선택하세요.": "选择一个项目。",
"같은 제목의 문서가 있습니다.": "文档已具有此标题。",
"문서를 문서로": "文档到文档",
"문서를 슬라이드로": "文档到幻灯片",
"문서를 하이퍼링크로": "文档到超链接",
"새로운 문서": "新文件",
"문서 목록": "文件",
"작업 묶음 저장": "保存收藏",
"문서 삭제": "删除文档",
"마크다운": "降价",
"공유": "分享",
"발표": "展示",
"본문": "身体",
"글자색": "文字颜色",
"배경색": "背景颜色",
"강조색": "强调色",
"자동 저장할 수 없습니다. 작업 묶음을 내려받으세요.": "自动保存失败。下载合集。",
"저장했습니다.": "已保存。",
"불러왔습니다.": "进口的。",
"이 문서를 삭제할까요?": "删除这个文档？",
"내용이 깁니다. 작업 묶음을 내려받으세요.": "此内容对于链接来说太长。下载合集。",
"전체 화면을 열 수 없습니다.": "全屏不可用。",
"공유 문서를 읽을 수 없습니다.": "无法读取共享文档。",
"복사": "复制",
"텍스트 결과": "文本结果",
"복사했습니다.": "已复制。",
"복사할 수 없습니다. 선택한 내용을 직접 복사하세요.": "复制失败。手动复制选定的文本。",
"줄바꿈 제거기": "断线去除器",
"생성기 목록": "发电机",
"원문": "来源",
"문단 안의 줄바꿈을 공백으로 바꾸고 문단 사이의 빈 줄은 유지합니다.": "将段落内的换行符替换为空格并保留段落符。",
"입력 내용은 이 브라우저에서만 처리합니다.": "您的文本仅在此浏览器中处理。",
"폰트": "字体",
"파일 상태": "文件状态",
"미선택": "未选择",
"준비됨": "准备好",
"실패": "失败的",
"대기": "待办的",
"교체 실패": "更换失败",
"출력 단계": "导出步骤",
"고정 기준": "参考",
"현재": "当前的",
"비교 화면": "比较",
"고정한 비교 이미지": "固定参考图像",
"같은 시각의 현재 이미지": "同时显示当前图像",
"먼저 비교 기준을 고정하세요.": "首先固定参考图像。",
"되돌리기 안내": "撤消帮助",
"입력을 확정하면 되돌리기 이력에 기록됩니다.": "确认的编辑将添加到撤消历史记录中。",
"단축키": "快捷方式",
"입력 칸 밖에서 되돌리기": "撤消外部输入字段",
"도움말 닫기": "关闭帮助",
"기준 고정": "引脚参考",
"기준 해제": "清晰的参考",
"같은 장면·시각·데이터 행에서 비교합니다. 고정한 이미지는 저장과 출력에 포함되지 않습니다.": "比较相同的场景、时间和数据行。参考图像不包含在保存的项目和导出中。",
"크기가 달라졌습니다. 비교 기준을 다시 고정하세요.": "尺寸发生变化。固定新参考。",
"기준 장면이 없습니다. 비교 기준을 다시 고정하세요.": "参考场景丢失。固定新参考。",
"장면 길이가 달라졌습니다. 비교 기준을 다시 고정하세요.": "场景持续时间发生变化。固定新参考。",
"기준 행이 없습니다. 비교 기준을 다시 고정하세요.": "参考行丢失。固定新参考。",
"원본 준비": "准备来源",
"이미지 생성": "渲染图像",
"파일 구성": "构建文件",
"테스트 생성기에서 사용할 수 있습니다.": "在测试生成器中可用。",
"파일 형식과 처리 상태를 구분합니다.": "文件格式和处理状态分别显示。",
"단계 상태 예시": "步骤状态示例",
"상태별 표시 예시입니다. 실제 출력은 테스트 생성기에서 시험하세요.": "这些都是国家的例子。在测试生成器中尝试真实的导出。",
"현재 색 변경": "改变颜色",
"화면 비교 예시입니다. 같은 장면과 시각에서 색을 비교합니다.": "在此示例中比较同一场景和时间的颜色。",
"Basics · 생성기": "基础知识·生成器",
"테스트 생성기": "测试发生器",
"화면을 이루는 기본값과 기본 요소를 한곳에서 확인합니다.": "探索构成界面的共享值和原生元素。",
"Basics 목차": "基础内容",
"디자인": "设计",
"아이콘": "图标",
"기본 HTML": "原生 HTML",
"상태 테마": "状态主题",
"같은 공통 값을 입력·버튼·패널·메뉴에 사용합니다.": "输入、按钮、面板和菜单使用相同的共享值。",
"글자체 계열": "字体系列",
"모서리": "角球",
"그림자": "阴影",
"겹침 순서": "堆叠顺序",
"컨트롤 높이": "控制高度",
"Remix Icon SVG를 사용하며 글자색을 따릅니다. 아이콘만 있는 버튼에는 동작 이름을 붙입니다.": "Remix Icon SVG 遵循文本颜色。仅图标按钮具有可访问的操作名称。",
"아이콘 크기": "图标大小",
"예시 추가": "添加示例",
"추가 횟수: {count}": "添加次数：{count}",
"본문은 UI와 구분합니다. 제목·목록·강조·기본 입력의 의미를 유지합니다.": "文档文本与用户界面是分开的。标题、列表、强调和本地输入保留其含义。",
"본문 예시": "文档示例",
"문서 제목": "文件标题",
"문서를 읽고 쓰는 영역입니다.": "用于阅读和编写文档的区域。",
"굵은 강조": "大胆强调",
"기울임 강조": "斜体强调",
"본문 링크": "文字链接",
"두 번째 제목": "第二标题",
"세 번째 제목": "第三标题",
"네 번째 제목": "第四个标题",
"다섯 번째 제목": "第五标题",
"여섯 번째 제목": "第六标题",
"순서 없는 항목": "未订购的商品",
"하위 항목": "嵌套项目",
"순서 있는 항목": "订购的商品",
"다음 항목": "下一项",
"인용문은 면과 여백으로 구분합니다.": "引号使用独特的表面和间距。",
"표 예시": "示例表",
"항목": "物品",
"값": "价值",
"자세히 보기": "显示详情",
"기본 details의 여닫기 동작을 유지합니다.": "保留打开和关闭的本机细节。",
"기본 입력": "本机输入",
"비활성 입력": "禁用输入",
"선택 항목": "可选择的项目",
"비활성 선택": "禁用选项",
"범위": "范围",
"확인": "查看",
"입력을 확인했습니다.": "输入已检查。",
"영역별 의미에 맞춰 색을 적용합니다. 작업의 색상이나 전체 화면 테마는 바꾸지 않습니다.": "颜色表达了每个区域的作用。它们不会更改图稿颜色或页面主题。",
"색과 함께 문구로 상태를 설명합니다.": "文本与颜色一起解释状态。",
"Basics 사용 안내": "基础知识指南",
"28 드롭다운": "28 下拉菜单",
"작업": "行动",
"이동": "前往",
"제목 표시 중": "标题可见",
"제목 숨김": "标题隐藏",
"항목 실행 후 닫힙니다. Tab으로 이동하고 Escape로 닫습니다.": "选择要关闭的项目。使用 Tab 移动并使用 Escape 关闭。",
"값의 타입이 올바르지 않습니다.": "该值的类型无效。",
"원본 자산이 없습니다: {id}": "源资源缺失：{id}",
"언어": "语言",
"한국어": "한국어",
"이미지 카드 생성기": "图像卡生成器",
"이미지 카드 생성기 · 로컬 테스트": "图片卡生成器·本地测试",
"컴포넌트 테스트 생성기": "元件测试发生器",
"생성기 컴포넌트": "发电机组件",
"생성기 컴포넌트 · 민구홍 매뉴팩처링": "发电机组件·民谷宏制造",
"민구홍 매뉴팩처링": "民谷宏制造有限公司",
"로컬 테스트": "本地测试",
"다시 실행": "重做",
"불러오기": "打开",
"작업 저장": "保存项目",
"자동 저장 복원": "恢复自动保存",
"패널 숨기기": "隐藏面板",
"패널 표시": "显示面板",
"화면 설정": "查看设置",
"작업 JSON 선택": "选择项目 JSON",
"미리보기": "预览",
"설정": "设置",
"작업 미리보기. 모션 테스트에서는 Space로 재생 전환": "项目预览。按空格键播放或暂停运动测试。",
"입력한 텍스트와 설정으로 생성한 이미지 카드": "根据当前文本和设置生成的图像卡",
"여백 안내": "边距参考线",
"모션 테스트": "运动测试",
"일시 정지": "暂停",
"재생": "玩",
"재생 위치": "播放头",
"텍스트가 영역을 넘칩니다. 크기나 내용을 조정하세요.": "文本溢出画布。调整大小或内容。",
"프리셋": "预设",
"사용자 설정": "风俗",
"출력 설정": "导出设置",
"이미지 준비 중…": "正在准备图像...",
"PNG 내보내기": "导出 PNG",
"출력 취소": "取消导出",
"저장하지 않은 변경": "未保存的更改",
"변경 없음": "没有变化",
"테스트 화면": "测试屏幕",
"컴포넌트 21종": "21个组件",
"컴포넌트 27종": "27个组件",
"동작 테스트": "行为测试",
"상태 보기": "显示状态",
"기본값으로": "重置",
"테스트 상태": "测试状态",
"확정된 작업 값": "承诺的价值观",
"임시 입력": "输入草稿",
"최근 이벤트": "近期活动",
"패널 위치": "面板位置",
"오른쪽": "正确的",
"왼쪽": "左边",
"패널 너비": "面板宽度",
"패널 숨기기 허용": "允许隐藏面板",
"선택 영역": "可选区域",
"출력 배율": "出口规模",
"여백 안내선과 모션 테스트는 PNG에 포함하지 않습니다.": "PNG 中不包含边距参考线和运动测试。",
"내용과 설정을 생성기의 기본값으로 되돌립니다.": "恢复生成器的默认内容和设置。",
"초기화한 뒤 되돌릴 수 있습니다.": "您可以撤消重置。",
"저장하지 않은 변경이 있습니다. 선택한 작업을 불러올까요?": "有未保存的更改。打开选定的项目？",
"현재 작업과 되돌리기 기록을 교체합니다.": "这将替换当前项目及其撤消历史记录。",
"취소": "取消",
"적용": "申请",
"내용": "内容",
"텍스트": "文本",
"출처": "信用",
"타이포그래피": "版式",
"글자 크기": "字体大小",
"행간": "线高",
"배": "×",
"글자색": "文字颜色",
"정렬": "结盟",
"가운데": "中心",
"캔버스": "帆布",
"비율": "比率",
"3:4 — 세로": "3:4 — 肖像",
"1:1 — 정사각형": "1:1 — 正方形",
"4:5 — 세로": "4:5 — 肖像",
"9:16 — 스토리": "9:16 — 故事",
"여백": "填充",
"투명 배경": "透明背景",
"배경색": "背景颜色",
"기본": "默认",
"어두운 배경": "深色背景",
"안내": "信息",
"안내 카드": "信息卡",
"자동 저장 대기": "等待自动保存",
"자동 저장 완료": "自动保存",
"자동 저장 실패: {detail}": "自动保存失败：{详细信息}",
"자동 저장 사용 불가: {detail}": "自动保存不可用：{详细信息}",
"현재 작업을 자동 저장 작업으로 교체할까요?": "用自动保存替换当前项目？",
"자동 저장 작업을 복원했습니다.": "恢复了自动保存。",
"미리보기 헤더": "预览标题",
"미리보기 푸터": "预览页脚",
"패널 헤더": "面板标题",
"패널 푸터": "面板页脚",
"기본값으로 되돌리기": "重置为默认值",
"작업 불러오기": "打开项目",
"입력 오류를 먼저 수정하세요.": "首先纠正输入错误。",
"기본값으로 되돌렸습니다.": "恢复了默认值。",
"작업을 불러왔습니다.": "打开了项目。",
"작업 JSON 다운로드를 요청했습니다.": "请求下载项目 JSON。",
"작업 JSON은 2MB 이하만 불러올 수 있습니다.": "项目 JSON 必须为 2 MB 或更小。",
"JSON 형식을 읽을 수 없습니다.": "无法读取 JSON 格式。",
"이미지를 준비하고 있습니다.": "准备图像。",
"PNG 다운로드를 요청했습니다.": "请求下载 PNG。",
"출력을 취소했습니다.": "导出已取消。",
"복원할 자동 저장 작업이 있습니다.": "可以使用自动保存的项目。",
"로컬 테스트 준비 완료": "本地测试准备就绪",
"생성기를 준비하고 있습니다. 로컬 HTTP 서버에서 열어주세요.": "准备发电机。从本地 HTTP 服务器打开它。",
"generator.json을 읽을 수 없습니다.": "无法读取generator.json。",
"로컬 HTTP 서버로 실행했는지 확인하세요.": "检查您是否使用本地 HTTP 服务器。",
"28개 묶음 · 하나의 작업 · 브라우저 안에서 처리": "28组·1个项目·在浏览器中处理",
"이미지 카드": "形象卡",
"카탈로그": "目录",
"자동 검사": "自动化测试",
"화면": "屏幕",
"테스트 작업 선택": "选择测试项目",
"초 ·": "s·",
"현재 작업 결과": "当前项目产出",
"출력 진행률": "导出进度",
"출력 준비 중": "准备出口",
"작업 상태 보기": "项目状态",
"임시 입력은 확정 전까지 작업 파일에 들어가지 않습니다. 자산 원본은 이력에서 참조로 공유합니다.": "草稿输入仅在提交后保存。撤消历史记录共享对源资产的引用。",
"컴포넌트 설정": "组件设置",
"컴포넌트로 이동": "跳转到组件",
"짧은 라벨을 왼쪽에": "将短标签放在左侧",
"선택한 파일 없음": "未选择文件",
"원본 제거": "删除源",
"원본 다운로드": "下载源码",
"PDF 원본의 보관·복원을 시험합니다. 페이지 렌더링은 제품별 처리부에서 담당합니다.": "测试 PDF 源存储和恢复。每个产品都提供自己的页面渲染器。",
"누르는 동안 기본값 비교": "按住可比较默认值",
"위치·회전 함께 초기화": "重置位置和旋转",
"이미지 한 개를 여기에 놓으세요.": "在此处放置一张图像。",
"위로": "向上移动",
"아래로": "下移",
"제거": "消除",
"선택한 장면 이름": "所选场景名称",
"장면 추가": "添加场景",
"선택 장면 복제": "重复场景",
"파일을 준비하고 있습니다.": "准备文件。",
"손상된 이미지 교체 시험": "测试损坏的图像替换",
"자동 저장 실패 시험": "测试自动保存失败",
"켜짐": "在",
"꺼짐": "离开",
"실패해도 기존 원본과 수동 작업 저장을 유지합니다.": "发生故障后，现有来源和手动保存仍然可用。",
"장면마다 같은 길이를 사용합니다. 같은 시드·시간은 같은 결과를 만듭니다.": "场景共享一个持续时间。相同的种子和时间产生相同的结果。",
"전체": "全部的",
"초": "s",
"CSV 데이터": "CSV 数据",
"이전 행": "上一行",
"다음 행": "下一行",
"그룹 예시": "团体范例",
"설명": "描述",
"숨은 입력": "隐藏输入",
"탭은 화면 상태입니다. 입력 오류가 있는 탭은 저장 시 열립니다.": "选项卡是视图设置。保存后会显示一个包含输入错误的选项卡。",
"접힌 입력": "折叠输入",
"축소": "缩小",
"확대": "放大",
"맞춤": "合身",
"안내선 표시": "显示指南",
"확대·안내선·재생 위치는 작업 값과 분리되며 출력에 섞이지 않습니다.": "缩放、参考线和播放头是视图设置，不会影响导出。",
"언어는 작업 값과 별도로 이 브라우저에 보관합니다.": "UI 语言与项目值分开保存在此浏览器中。",
"파일명·글자 크기 함께 편집": "一起编辑文件名和字体大小",
"적용하면 한 번의 이력으로, 취소하면 두 값 모두 원래대로 돌아갑니다.": "应用创建一个撤消步骤。取消会恢复这两个值。",
"출력 형식": "导出格式",
"PNG 이미지": "PNG图像",
"SVG 문서 — PNG 이미지 포함": "SVG 文档 — 包括 PNG 图像",
"PNG 프레임 묶음 ZIP": "PNG 框架 ZIP",
"배율": "规模",
"출력 실패 복구 시험": "测试导出失败恢复",
"프레임 묶음에는 시각·장면 ID를 기록한 JSON을 포함합니다. 최대 120프레임입니다.": "帧档案包括 JSON 格式的时间戳和场景 ID。限制：120 帧。",
"결과 내보내기": "导出结果",
"상태:": "地位：",
"모든 값은 이 브라우저 안에서 처리됩니다.": "所有值都在此浏览器中处理。",
"기반 검토 기록": "基金会审查",
"두 값 함께 편집": "编辑两个值",
"파일명": "文件名",
"각 컴포넌트를 바꾸고 되돌리기·저장·출력을 시험하세요.": "编辑组件并尝试撤消、保存和导出。",
"자동 저장 준비": "准备自动保存",
"원본을 선택하면 실제 읽기·검증·교체가 실행됩니다.": "选择源会读取、验证并替换实际文件。",
"준비": "准备好",
"준비 중": "准备中",
"출력 중": "出口",
"취소됨": "取消",
"실패 — 다시 시도할 수 있습니다": "失败 - 您可以重试",
"완료": "完全的",
"실패 복구 시험 중입니다. 수동 저장은 사용할 수 있습니다.": "故障恢复测试处于活动状态。可以手动保存。",
"파일 읽는 중": "读取文件",
"파일을 불러왔습니다: {name}": "加载文件：{name}",
"파일 교체 실패: {detail}": "文件替换失败：{detail}",
"원본을 제거했습니다. 되돌리기로 복원할 수 있습니다.": "删除了源。撤消即可恢复它。",
"작업 파일 다운로드를 요청했습니다.": "请求下载项目。",
"현재 작업을 선택한 파일로 교체할까요?": "用所选文件替换当前项目？",
"불러오기 실패: {detail}": "打开失败：{详细信息}",
"복원 실패: {detail}": "恢复失败：{详细信息}",
"기본값으로 되돌릴까요? 되돌릴 수 있습니다.": "重置为默认值？您可以撤消此操作。",
"출력을 준비하고 있습니다.": "准备出口。",
"결과 다운로드를 요청했습니다.": "请求下载结果。",
"출력을 취소했습니다. 작업은 유지됩니다.": "导出已取消。您的项目没有改变。",
"출력 실패: {detail}": "导出失败：{详细信息}",
"테스트 생성기를 준비하고 있습니다.": "准备测试生成器。",
"01 텍스트": "01 正文",
"02 입력 상태": "02 输入状态",
"03 숫자와 슬라이더": "03 数字和滑块",
"04 선택": "04 选型",
"05 색상과 배경": "05 颜色和背景",
"06 버튼과 토글": "06 按钮和开关",
"07 크기와 위치": "07 尺寸和位置",
"08 여백과 회전": "08 填充和旋转",
"09 글자체와 타이포그래피": "09 字体和版式",
"10 파일과 이미지": "10 文件和图像",
"11 여러 파일과 순서": "11 文件和订购",
"12 파일 처리 상태": "12 文件处理状态",
"13 그라디언트": "13 渐变",
"14 크롭": "14 作物",
"15 재생과 타임라인": "15 回放和时间线",
"16 데이터와 페이지": "16 数据和页面",
"17 그룹과 탭": "17 组和选项卡",
"18 미리보기 조작": "18 预览控件",
"19 헤더와 푸터": "19 页眉和页脚",
"20 다이얼로그": "20 对话",
"21 출력과 진행 상태": "21 出口及进展",
"22 검색 선택": "22 可搜索选择",
"23 태그": "23 标签",
"24 상태 안내": "24 反馈",
"25 팔레트와 알파": "25 调色板和 Alpha",
"26 검색과 표": "26 搜索和表格",
"27 파일 상세": "27 文件详细信息",
"제목": "标题",
"본문": "身体",
"필수 입력": "所需输入",
"읽기 전용": "只读",
"추가 입력 사용": "启用额外输入",
"추가 입력": "额外输入",
"자동 크기": "自动尺寸",
"빈 값은 자동입니다. 0과 다르게 저장됩니다.": "空意味着自动。它的存储方式与零不同。",
"반복 개수": "副本",
"불투명도": "不透明度",
"방향": "方向",
"세로": "肖像",
"가로": "景观",
"제목 포함": "包括标题",
"출처 포함": "包括信用",
"결과 표시": "显示结果",
"크기": "尺寸",
"너비": "宽度",
"높이": "高度",
"가로세로 비율 고정": "锁定纵横比",
"위치": "位置",
"기준점": "锚",
"위": "顶部",
"아래": "底部",
"모든 방향에 같은 값 적용": "在所有边上使用相同的值",
"회전": "旋转",
"글자체": "字体",
"굵기": "重量",
"자간": "字母间距",
"폰트 파일": "字体文件",
"이미지": "图像",
"PDF 원본": "PDF源",
"장면": "场景",
"색상": "颜色",
"그라디언트 사용": "使用渐变",
"그라디언트": "坡度",
"시작": "开始",
"끝": "结尾",
"각도": "角度",
"이미지 크롭": "图像裁剪",
"가로 이동": "水平偏移",
"세로 이동": "垂直偏移",
"길이": "期间",
"프레임률": "帧率",
"반복 재생": "环形",
"무작위 시드": "随机种子",
"CSV 파일": "CSV 文件",
"제목 열": "标题栏",
"메모": "笔记",
"접힌 그룹의 필수 입력": "折叠组中所需的输入",
"포스터": "海报",
"여백의 합은 캔버스 크기보다 작아야 합니다.": "组合内边距必须小于画布。",
"문자 범주": "人物类别",
"범주": "类别",
"라틴 문자": "拉丁",
"한글": "韩文",
"기호": "符号",
"예외 문자": "异常字符",
"태그": "标签",
"배경색 불투명도": "背景颜色不透明度",
"시스템 산세리프": "无衬线系统",
"시스템 세리프": "系统衬线",
"시스템 고정폭": "系统等宽字体",
"기본 화면용 글자체": "默认屏幕字体",
"본문용 글자체": "正文字体",
"폭이 일정한 글자체": "等宽字体",
"사용할 수 없는 글자체": "不可用的字体",
"{label} 슬라이더": "{标签}滑块",
"{label} 선택": "选择{标签}",
"{label} 제거": "删除{标签}",
"{row}행 선택": "选择行{行}",
"자동": "自动的",
"숫자를 입력하세요.": "输入一个数字。",
"유한한 숫자를 입력하세요.": "输入一个有限的数字。",
"{min}–{max} 사이의 숫자를 입력하세요.": "输入一个介于 {min} 和 {max} 之间的数字。",
"{min} 이상의 숫자를 입력하세요.": "输入至少为 {min} 的数字。",
"{max} 이하의 숫자를 입력하세요.": "输入不大于 {max} 的数字。",
"{step} 단위로 입력하세요.": "以 {step} 为步长输入数字。",
"3자리 또는 6자리 HEX 코드를 입력하세요.": "输入 3 位或 6 位十六进制颜色。",
"선택 상태를 확인하세요.": "检查选择状态。",
"사용 가능한 항목을 선택하세요.": "选择一个可用的选项。",
"텍스트를 입력하세요.": "输入文字。",
"내용을 입력하세요.": "输入一个非空值。",
"{max}자 이내로 입력하세요.": "使用的字符数不得超过 {max} 个。",
"자산 참조를 확인하세요.": "检查资产参考。",
"복합 입력의 구조를 확인하세요.": "检查该组的结构。",
"목록 개수를 확인하세요.": "检查物品数量。",
"목록 항목 ID가 없거나 중복되었습니다.": "项目 ID 丢失或重复。",
"중복된 항목을 제거하세요.": "删除重复的项目。",
"진행 중인 묶음 편집을 먼저 마치세요.": "先完成当前的分组编辑。",
"이 생성기에서 지원하는 작업 파일이 아닙니다.": "该生成器不支持该项目文件。",
"작업 값의 구조를 확인하세요.": "检查项目价值结构。",
"출력 설정을 확인하세요.": "检查导出设置。",
"이 생성기는 자산을 지원하지 않습니다.": "该生成器不支持资产。",
"작업을 취소했습니다.": "操作已取消。",
"파일을 읽을 수 없습니다.": "无法读取文件。",
"빈 파일이거나 파일 용량 제한을 넘었습니다.": "文件为空或超出大小限制。",
"자산 ID가 유효하지 않습니다.": "资产 ID 无效。",
"PNG·JPEG·WebP 이미지를 선택하세요.": "选择 PNG、JPEG 或 WebP 图像。",
"이미지는 4천만 픽셀 이하를 사용하세요.": "使用 40 兆像素或更小的图像。",
"PDF 파일의 시작 정보를 읽을 수 없습니다.": "无法读取 PDF 标题。",
"지원하지 않는 자산 종류입니다.": "不受支持的资产类型。",
"자산 ID가 중복되었습니다.": "资产 ID 重复。",
"작업 자산의 전체 용량 제한을 넘었습니다.": "总资产规模超出项目限制。",
"자산 목록을 확인하세요.": "检查资产清单。",
"사용하지 않는 자산이 작업 파일에 포함되어 있습니다.": "该项目包括未使用的资产。",
"작업의 원본 자산이 누락되었습니다.": "项目中缺少源资产。",
"자산 데이터 형식·용량을 확인하세요.": "检查资产数据格式和大小。",
"작업 파일이 허용 용량을 넘었습니다.": "项目文件超出大小限制。",
"작업 JSON을 읽을 수 없습니다.": "无法读取项目 JSON。",
"이 작업 형식의 변환기가 연결되어 있지 않습니다.": "没有为此项目格式注册转换器。",
"자동 저장소 응답 시간이 초과되었습니다.": "自动保存存储超时。",
"다른 창에서 저장소를 사용 중입니다.": "存储正在另一个窗口中使用。",
"자동 저장을 완료하지 못했습니다.": "无法完成自动保存。",
"출력이 이미 진행 중입니다.": "出口已经在进行中。",
"CSV는 2MB 이하를 사용하세요.": "使用 2 MB 或更小的 CSV 文件。",
"CSV의 따옴표를 확인하세요.": "检查 CSV 引号。",
"CSV의 따옴표가 닫히지 않았습니다.": "CSV 引号未闭合。",
"CSV의 열 이름·행 길이·행 개수(최대 1000)를 확인하세요.": "检查 CSV 列名称、行长度和 1,000 行限制。",
"실패 복구 시험: 두 번째 프레임에서 중단했습니다.": "恢复测试：停在第二帧。",
"실패 복구 시험: 출력 생성을 중단했습니다.": "恢复测试：停止导出。",
"테스트 출력은 120프레임 이하로 설정하세요.": "测试导出最多支持 120 帧。",
"프레임 묶음은 64MB 이하로 출력하세요.": "将帧存档保持在 64 MB 或以下。",
"프레임 수·크기·배율을 줄이세요. 테스트 출력의 전체 픽셀 한도를 넘었습니다.": "减少帧数、大小或比例。测试导出超出总像素限制。",
"이미지를 생성할 수 없습니다.": "无法创建图像。",
"검색해서 선택": "搜索选择",
"검색 결과가 없습니다.": "没有找到结果。",
"선택한 항목": "所选项目",
"태그는 40자 이내, 전체 {max}개까지 입력하세요.": "最多使用 {max} 个标签，每个标签不超过 40 个字符。",
"추가": "添加",
"쉼표나 줄바꿈으로 나눈 항목을 Enter로 추가합니다. 중복은 한 번만 저장합니다.": "用逗号或换行符分隔项目，然后按 Enter。重复项存储一次。",
"닫기": "关闭",
"선택한 이미지": "选定的图像",
"종류": "类型",
"용량": "尺寸",
"데이터": "数据",
"상태": "地位",
"사용 준비 완료": "准备使用",
"행 검색": "搜索行",
"정렬 기준": "排序方式",
"원래 순서": "原始订单",
"검색 지우기": "清除搜索",
"선택": "选择",
"페이지": "页",
"이전": "以前的",
"다음": "下一个",
"글자체 검색": "搜索字体",
"태그와 범주는 작업에 저장하는 메타데이터입니다. 출력 이미지의 글자를 자동 교체하지 않습니다.": "标签和类别保存为项目元数据。它们不会自动替换输出图像中的文本。",
"상태 예시": "示例状态",
"정보": "信息",
"성공": "成功",
"주의": "警告",
"오류": "错误",
"빈 상태": "空的",
"처리 중": "加工",
"확인 필요": "需要检查",
"처리 실패": "处理失败",
"아직 항목이 없습니다.": "还没有商品。",
"설정을 바꾸면 미리보기에 반영됩니다.": "设置更改会更新预览。",
"작업을 완료했습니다.": "操作完成。",
"원본과 출력 설정을 확인하세요.": "检查源和导出设置。",
"기존 작업은 유지됩니다. 다시 시도할 수 있습니다.": "您的项目将被保留。您可以重试。",
"첫 항목을 추가해 시작하세요.": "添加第一个项目开始。",
"작업을 준비하고 있습니다.": "准备手术。",
"다시 시도": "重试",
"첫 항목 추가": "添加第一项",
"안내 다시 표시": "再次显示通知",
"배경색 팔레트": "背景调色板",
"색의 알파는 전체 불투명도와 별도로 저장됩니다.": "颜色 Alpha 与整体不透明度分开存储。",
"CSV를 선택하면 실제 데이터로 바뀝니다. 아래는 검색과 정렬을 위한 예시입니다.": "选择 CSV 来浏览实际数据。该示例演示了搜索和排序。",
"아직 파일이 없습니다.": "还没有文件。",
"파일 선택으로 이동": "转到文件选择",
"같은 파일 다시 시도": "重试同一文件",
"0.8–3 사이, 0.1 단위": "0.8–3，步长为 0.1",
"1080 × 1440 · 예시 파일": "1080 × 1440 · 样本文件",
"Escape로 닫기 · 원래 위치로 포커스 복귀": "退出关闭·焦点返回扳机",
"Kirby Lab 기준": "基于卡比实验室",
"PNG, JPEG, WebP 이미지를 선택하세요.": "选择 PNG、JPEG 或 WebP 图像。",
"book.pdf · 상태 예시": "book.pdf · 示例状态",
"가운데 오른쪽": "中右",
"가운데 왼쪽": "中左",
"같은 입력을 두 배치로 비교합니다.": "比较两种布局中的相同输入。",
"개": "项目",
"개수": "数数",
"격자 안내": "网格指南",
"고급 설정": "高级设置",
"그라디언트 미리보기": "渐变预览",
"그룹과 탭": "组和选项卡",
"글자체와 타이포그래피": "字体和版式",
"글자체를 읽을 수 없습니다.": "无法读取字体。",
"글자 크기 슬라이더": "字体大小滑块",
"글자색 선택": "选择文字颜色",
"기본형, 복합형, 상태, 영역별 컨트롤": "基本输入、复合输入、状态和区域控制",
"기준점 선택": "选择锚点",
"끝 색상": "结束颜色",
"끝 색상 선택": "选择结束颜色",
"내보내기 설정": "导出设置",
"내보내기 설정을 적용했습니다.": "应用导出设置。",
"내보내는 중": "出口",
"다시 선택": "再次选择",
"다음 페이지": "下一页",
"다이얼로그": "对话",
"다이얼로그 열기": "打开对话框",
"단어 단위 줄바꿈": "换行",
"데이터 예시": "样本数据",
"데이터 파일": "数据文件",
"데이터와 페이지": "数据和页面",
"도움말": "帮助",
"뒤표지": "封底",
"라벨 배치": "标签放置",
"라벨 없는 아이콘 버튼": "没有可见标签的图标按钮",
"모든 컴포넌트 시험하기": "尝试所有组件",
"배경색 미리보기": "背景预览",
"배경색 선택": "选择背景颜色",
"버튼과 토글": "按钮和切换开关",
"버튼으로 순서를 바꿀 수 있습니다.": "使用按钮更改顺序。",
"번호": "数字",
"변경한 설정이 현재 작업에 적용됩니다.": "更改的设置将应用于当前项目。",
"보조 동작": "次要动作",
"불투명도 슬라이더": "不透明度滑块",
"비활성": "残疾人",
"빈 값": "空值",
"사용할 수 없는 선택": "无法选择",
"사용할 수 없는 설정": "不可用的设置",
"색상과 배경": "颜色和背景",
"생성기로 돌아가기": "返回发电机",
"설정 종류": "设置类别",
"설정을 적용할까요?": "应用这些设置？",
"순서를 바꿨습니다.": "改变了顺序。",
"숫자와 슬라이더": "数字和滑块",
"스타일": "风格",
"시작 색상": "起始颜色",
"시작 색상 선택": "选择开始颜色",
"아래 가운데": "底部中心",
"아래 오른쪽": "右下角",
"아래 왼쪽": "左下角",
"안내선": "指南",
"앞표지": "封面",
"여러 파일과 순서": "文件和订购",
"여백과 회전": "填充和旋转",
"연도": "年",
"예상 크기": "预计尺寸",
"왼쪽 라벨": "标签在左边",
"왼쪽 라벨 글자 크기 슬라이더": "左侧带有标签的字体大小滑块",
"왼쪽 라벨 글자색 선택": "选择左侧带有标签的文本颜色",
"왼쪽 라벨은 입력 공간이 좁아지면 위쪽으로 전환됩니다. 설명과 오류는 입력 아래에 표시됩니다. 여러 줄 본문과 복합 입력의 전체 제목은 위쪽 배치를 기본으로 합니다.": "当空间狭窄时，左侧的标签会移动到输入上方。帮助和错误显示在输入下方。默认情况下，多行文本和复合组的标签位于上方。",
"원본 파일 없음": "源文件丢失",
"위 가운데": "顶部中心",
"위 오른쪽": "右上",
"위 왼쪽": "左上",
"위쪽 라벨": "上面的标签",
"위쪽 라벨 · 기본 입력": "上面的标签·默认输入",
"위쪽 라벨 글자 크기 슬라이더": "字体大小滑块，上面有标签",
"위쪽 라벨 글자색 선택": "选择上方标签的文本颜色",
"유효한 HEX 코드를 입력하세요.": "输入有效的十六进制颜色。",
"이미지 복제": "重复图像",
"이미지 제거": "删除图像",
"이미지 준비 중": "准备图像",
"이미지 한 개를 선택하세요.": "选择一张图像。",
"이미지를 여기에 놓으세요.": "在此处放置图像。",
"이미지를 읽을 수 없습니다.": "无法读取图像。",
"이전 페이지": "上一页",
"입력 상태": "输入状态",
"입력에서 출력까지": "从输入到输出",
"자동 줄바꿈": "自动缠绕",
"재생 컨트롤. 이 영역에서 스페이스 키로 재생 전환": "播放控制。在此区域按空格键可播放或暂停。",
"재생과 타임라인": "回放和时间线",
"제목을 입력하세요": "输入标题",
"주요 동작": "主要行动",
"지원하는 형식의 파일을 선택하세요.": "选择支持的文件格式。",
"진행 중인 상태의 디자인 예시입니다.": "正在进行的操作的设计示例。",
"초기화": "重置",
"최대 3열 · Primary · Quiet · Icon · Switch": "最多 3 列 · 主要 · 安静 · 图标 · 开关",
"출력": "出口",
"출력 진행률 예시": "导出进度示例",
"출력과 진행 상태": "出口及进展",
"컴포넌트 디자인 시안 · 생성·저장·출력은 연결 전": "组件目录 · 完整项目保存和导出位于测试生成器中",
"컴포넌트 시안입니다. 파일은 생성하지 않습니다.": "这是一个组件示例。没有生成文件。",
"크기와 위치": "尺寸和位置",
"크롭": "庄稼",
"크롭 확대 슬라이더": "裁剪缩放滑块",
"파일 선택": "选择文件",
"파일 선택됨": "已选择文件",
"파일 읽기 진행률": "文件读取进度",
"파일 처리 상태": "文件处理状态",
"파일과 이미지": "文件和图像",
"파일을 불러왔습니다.": "已加载文件。",
"패널": "控制板",
"패널 내용": "面板内容",
"포커스": "重点",
"포함할 항목": "要包含的项目",
"미리보기 조작": "预览控件",
"항목을 삭제했습니다.": "已删除该项目。",
"헤더와 푸터": "页眉和页脚",
"형식": "格式",
"회전 슬라이더": "旋转滑块",
"되돌리기 · ⌘/Ctrl+Z": "撤消 · ⌘/Ctrl+Z",
"다시 실행 · ⌘/Ctrl+Shift+Z": "重做 · ⌘/Ctrl+Shift+Z",
"검색 결과": "搜索结果",
"{label} 형식": "{标签}格式",
"R, G, B · 각각 0–255": "R、G、B · 各 0–255",
"H, S, L · 0–360, 0–100%, 0–100%": "高、中、低 · 0–360、0–100%、0–100%",
"RGB는 0–255 사이의 정수 세 개를 입력하세요.": "输入 0 到 255 之间的三个 RGB 整数。",
"HSL은 0–360의 색상각과 0–100%의 채도·명도를 입력하세요.": "输入 0 到 360 之间的色调，以及 0% 到 100% 之间的饱和度和亮度。",
"컨트롤 크기": "控制尺寸",
"작게": "小的",
"크게": "大的",
"크기 예시 입력": "输入尺寸示例",
"크기 예시 선택": "尺寸示例选择",
"크기는 화면 옵션입니다. 터치 환경에서도 선택한 크기를 유지합니다.": "大小是一个视图选项。触摸控制保持选定的尺寸。",
"컴포넌트 카탈로그": "元件目录",
"왼쪽 위": "左上",
"오른쪽 위": "右上",
"왼쪽 아래": "左下角",
"오른쪽 아래": "右下角",
"파일 카드 높이": "文件卡高度",
"상세형": "详细的",
"한 줄형": "单排",
"교체": "代替",
"선택": "选择",
"기본값 비교": "比较",
"위치 초기화": "复位位置",
"교체 실패 시험": "测试失败",
"다시 표시": "再次显示",
"설정 편집": "编辑设置",
"비교 버튼은 누르는 동안 기본값을 보여줍니다. 위치 초기화는 회전도 함께 되돌립니다.": "按住“比较”可查看默认值。重置位置也会重置旋转。",
"예제 목차": "示例内容",
"용도": "目的",
"옵션": "选项",
"페이지 안의 설명으로 이동합니다.": "跳转至本页的说明。",
  '현재 페이지 링크에는 aria-current="page"를 사용합니다.': 'Use aria-current="page" on the current page link.',
"현재 경로": "当前路径",
"상위 경로는 링크, 현재 위치는 텍스트로 표시합니다.": "将父位置显示为链接，将当前位置显示为文本。",
"공통 기준": "基础",
"사용 패턴": "图案",
"글자·색·간격을 확인합니다.": "检查类型、颜色和间距。",
"여러 컴포넌트를 하나의 작업으로 연결합니다.": "将组件连接到一个工作流程中。",
"링크가 이동하는 위치입니다.": "这是链接目的地。",
"원본 파일 상세 정보": "源文件详细信息",
"핵심 안내와 오류는 접이식 영역 밖에 표시합니다.": "将重要的说明和错误保留在披露之外。",
"예제 본문으로 건너뛰기": "跳至示例内容",
"Tab으로 포커스하면 본문 바로가기 링크가 나타납니다.": "使用 Tab 聚焦时会出现跳过链接。",
"예제 본문": "示例内容",
"본문으로 이동한 뒤 키보드 탐색을 이어갑니다.": "移动到内容后继续键盘导航。",
"미리보기 배경": "预览背景",
"밝게": "光",
"어둡게": "黑暗的",
"입력 비활성화": "禁用输入",
"입력 비활성화 시험": "测试禁用的输入",
"비활성화를 해제하면 입력한 값과 미확정 입력이 유지됩니다. 이 견본은 작업 파일에 포함되지 않습니다.": "重新启用会保留值和未完成的编辑。该样本不包含在项目文件中。",
};
Object.assign(en, { "기본": "Default" });
Object.assign(en, {
  "원문을 바꾸면 결과를 다시 만듭니다. 결과의 직접 수정은 원문에 반영되지 않습니다.": "Changing the source regenerates the result. Editing the result does not change the source.",
  "비어 있지 않은 10 MiB 이하 파일을 선택해주세요.": "Choose a nonempty file no larger than 10 MiB.",
  "파일을 읽을 수 없습니다. 기존 문서는 유지됩니다.": "Could not read the file. Existing documents are unchanged.",
  "파일을 만들지 못했습니다. 다시 시도해주세요.": "Could not create the file. Try again.",
  "작업 파일을 만들지 못했습니다. 용량을 확인해주세요.": "Could not create the project file. Check its size.",
  "반복은 정수 또는 최소,최대 범위로 입력하세요.": "Enter a whole number or a minimum,maximum range.",
  "반복 횟수는 0부터 10000까지 입력하세요.": "Enter repeat counts from 0 to 10000.",
  "최소 반복 횟수는 최대 횟수보다 클 수 없습니다.": "The minimum repeat count cannot exceed the maximum.",
  "시작 문자와 끝 문자를 함께 입력하세요.": "Enter both the opening and closing characters."
});

// standalone:rainbow/assets/js/locale-preference.js
(() => {
  if (!globalThis.RainbowLocalePreference) {
    let chooseLocale3 = function(saved, languages = []) {
      const normalize = (value) => typeof value === "string" ? value.toLowerCase().split("-")[0] : "";
      if (supportedLocales2.includes(normalize(saved))) return normalize(saved);
      return languages.map(normalize).find((value) => supportedLocales2.includes(value)) || "ko";
    }, initialLocale2 = function() {
      let saved;
      try {
        saved = globalThis.document && globalThis.RainbowStorage.language().read();
      } catch {
      }
      return chooseLocale3(saved, globalThis.navigator?.languages || []);
    };
    var chooseLocale2 = chooseLocale3, initialLocale = initialLocale2;
    const supportedLocales2 = ["ko", "en"];
    globalThis.RainbowLocalePreference = { supportedLocales: supportedLocales2, chooseLocale: chooseLocale3, initialLocale: initialLocale2 };
  }
  if (globalThis.document) {
    document.documentElement.lang = globalThis.RainbowLocalePreference.initialLocale();
    document.documentElement.dir = "ltr";
  }
})();

// standalone:rainbow/assets/js/i18n.js
var { supportedLocales, chooseLocale } = globalThis.RainbowLocalePreference;
var locale = globalThis.RainbowLocalePreference.initialLocale();
var listeners = /* @__PURE__ */ new Set();
var getLocale = () => locale;
var onLocale = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function t(message2, params = {}, language = locale) {
  if (message2 == null) return "";
  if (typeof message2 === "object") {
    if ("literal" in message2) return String(message2.literal);
    if (message2.code || message2.error) return formatIssue(message2, language);
    params = message2.params || {};
    message2 = message2.key || "";
  }
  if (typeof message2 !== "string") return message2;
  if (language === "en" && /[가-힣]/.test(message2) && !(message2 in en) && globalThis.document?.documentElement.dataset.debugI18n === "true") console.warn("Missing translation:", message2);
  let text = language === "en" ? en[message2] ?? message2 : message2;
  return text.replace(/\{(\w+)\}/g, (match, key) => params[key] == null ? match : typeof params[key] === "object" ? t(params[key], {}, language) : String(params[key]));
}
var literal = (value) => ({ literal: String(value) });
function createTranslator(catalogs = {}) {
  function translate(value, params = {}, language = locale) {
    if (value == null) return "";
    if (typeof value === "object") {
      if ("literal" in value) return String(value.literal);
      if (value.code || value.error) return formatIssue(value, language);
      params = value.params || {};
      value = value.key || "";
    }
    if (typeof value !== "string") return value;
    const dictionary = catalogs[language] || {};
    const source = dictionary[value] ?? (language === "en" ? en[value] : void 0) ?? value;
    if (language !== "ko" && /[가-힣]/.test(value) && !(value in dictionary) && !(value in en) && globalThis.document?.documentElement.dataset.debugI18n === "true") console.warn("Missing translation:", value);
    return source.replace(/\{(\w+)\}/g, (match, key) => params[key] == null ? match : typeof params[key] === "object" ? translate(params[key], {}, language) : String(params[key]));
  }
  return translate;
}
var message = (key, params = {}) => ({ key, params });
var errorMessage = (error) => error?.issue || message(error?.message || String(error));
function formatIssue(issue, language = locale) {
  if (typeof issue === "string") return t(issue, {}, language);
  const p = issue.params || {};
  const keys = { "color.rgb": "RGB는 0–255 사이의 정수 세 개를 입력하세요.", "color.hsl": "HSL은 0–360의 색상각과 0–100%의 채도·명도를 입력하세요.", "number.syntax": "숫자를 입력하세요.", "number.finite": "숫자를 입력하세요.", "number.step": "{step} 단위로 입력하세요.", "color.hex": "3자리 또는 6자리 HEX 코드를 입력하세요.", "text.type": "텍스트를 입력하세요.", "text.required": "내용을 입력하세요.", "text.length": "{max}자 이내로 입력하세요.", "asset": "파일을 다시 선택하세요.", "object": "입력 내용을 확인하세요.", "list": "목록 개수를 확인하세요.", "list.unique": "중복된 항목을 제거하세요.", "item-id": "목록을 다시 불러오세요.", "option": "사용 가능한 항목을 선택하세요.", "boolean": "선택 상태를 확인하세요." };
  const key = issue.code === "number.range" ? p.min != null && p.max != null ? "{min}–{max} 사이의 숫자를 입력하세요." : p.min != null ? "{min} 이상의 숫자를 입력하세요." : "{max} 이하의 숫자를 입력하세요." : keys[issue.code] || issue.error || issue.key;
  const text = t(key, p, language);
  const path = issue.labels?.length ? issue.labels.map((label) => t(label, {}, language)) : issue.path;
  return path?.length ? path.join(" / ") + ": " + text : text;
}
function countLabel(count) {
  const n = new Intl.NumberFormat(locale).format(count);
  return locale === "ko" ? `${n}개` : new Intl.PluralRules(locale).select(count) === "one" ? `${n} item` : `${n} items`;
}
var ValidationError = class extends Error {
  constructor(issue) {
    super(formatIssue(issue, "ko"));
    this.issue = issue;
  }
};
var numberLabel = (value) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
var composing = false;
var pending = null;
var origin = null;
function setLocale(value, persist = true) {
  const next = supportedLocales.includes(value) ? value : "ko";
  if (composing) {
    pending = { value: next, persist };
    return;
  }
  locale = next;
  if (persist) try {
    globalThis.RainbowStorage.language().write(next);
  } catch {
  }
  if (globalThis.document) {
    document.documentElement.lang = next;
    document.documentElement.dir = "ltr";
  }
  listeners.forEach((fn) => fn(next));
}
if (globalThis.document) {
  document.documentElement.lang = locale;
  globalThis.addEventListener("storage", (event) => {
    if (globalThis.RainbowStorage.language().matches(event)) try {
      setLocale(chooseLocale(globalThis.RainbowStorage.language().read(), globalThis.navigator?.languages || []), false);
    } catch {
    }
  });
  const remember = (el) => {
    if (el?.matches('input:not([type="file"]),textarea')) origin = { element: el, start: el.selectionStart, end: el.selectionEnd };
  };
  document.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-language]") || event.target.closest("[data-dropdown-select]")?.previousElementSibling?.matches("[data-language]")) remember(document.activeElement);
  }, true);
  document.addEventListener("blur", (event) => {
    if (event.target.matches('input:not([type="file"]),textarea') && (event.relatedTarget?.closest("[data-language]") || event.relatedTarget?.closest("[data-dropdown-select]")?.previousElementSibling?.matches("[data-language]"))) {
      remember(event.target);
      event.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener("compositionstart", () => composing = true, true);
  document.addEventListener("compositionend", () => {
    composing = false;
    if (pending) {
      const next = pending;
      pending = null;
      queueMicrotask(() => setLocale(next.value, next.persist));
    }
  }, true);
}
function changeLanguage(event) {
  setLocale(event.target.value);
  if (origin?.element.isConnected) {
    const { element, start, end } = origin;
    origin = null;
    queueMicrotask(() => {
      element.focus();
      if (start != null) try {
        element.setSelectionRange(start, end);
      } catch {
      }
    });
  }
}

// standalone:rainbow/assets/js/locale-ui.js
function useLocale() {
  const supplied = inject("rainbow-locale", null);
  if (supplied) return supplied;
  const locale2 = ref(getLocale());
  const off = onLocale((value) => locale2.value = value);
  onScopeDispose(off);
  return { locale: locale2, t: (value, params) => {
    locale2.value;
    return t(value, params);
  }, countLabel: (value) => {
    locale2.value;
    return countLabel(value);
  }, numberLabel: (value) => {
    locale2.value;
    return numberLabel(value);
  }, changeLanguage };
}
var LanguageControl = { props: { id: { default: "language" }, disabled: Boolean }, setup: useLocale, template: `<label class="language-control" :for="id"><span>{{t('언어')}}</span><select class="select" :disabled="disabled" :id="id" data-language :value="locale" @change="changeLanguage"><option value="ko">한국어</option><option value="en">English</option></select></label>` };
var staticNode = (node) => node.isConnected && !node.parentElement?.closest("[data-v-app]");
function translateStatic(root = document) {
  const bindings = [];
  const walker = document.createTreeWalker(root.body || root, NodeFilter.SHOW_TEXT);
  let node;
  while (node = walker.nextNode()) {
    if (node.parentElement.closest("script,style,textarea,pre,[data-v-app],[data-user-content],[data-live-content],#catalog-extras")) continue;
    const target = node, source = node.textContent;
    if (/[가-힣]/.test(source)) bindings.push(() => {
      if (staticNode(target)) target.textContent = source.replace(source.trim(), t(source.trim()));
    });
  }
  for (const el of root.querySelectorAll("[aria-label],[title],[placeholder]")) {
    if (el.closest("[data-v-app],[data-user-content],[data-live-content],#catalog-extras")) continue;
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const source = el.getAttribute(attr);
      if (source && /[가-힣]/.test(source)) bindings.push(() => {
        if (el.isConnected && !el.closest("[data-v-app]")) el.setAttribute(attr, t(source));
      });
    }
  }
  const title = document.title;
  const update = () => {
    bindings.forEach((fn) => fn());
    document.title = t(title);
  };
  update();
  return onLocale(update);
}

// standalone:rainbow/assets/js/feedback-controls.js
var StatusBadge = { props: { state: { default: "empty" }, label: String }, setup: useLocale, template: `<span class="status-badge" :data-state="state" :data-theme="({ready:'positive',completed:'positive',loading:'info',running:'info',failed:'negative',cancelled:'notice'})[state] || 'passive'"><span aria-hidden="true">{{({ready:'✓',completed:'✓',loading:'…',running:'…',failed:'!',cancelled:'−'})[state] || '·'}}</span>{{t(label || ({empty:'미선택',ready:'준비됨',completed:'완료',loading:'처리 중',running:'처리 중',failed:'실패',cancelled:'취소됨',pending:'대기'})[state])}}</span>` };

// standalone:rainbow/assets/js/icons.js
var shapes = {
  "shuffle": '<path d="M18 17.8832V16L23 19L18 22V19.9095C14.9224 19.4698 12.2513 17.4584 11.0029 14.5453L11 14.5386L10.9971 14.5453C9.57893 17.8544 6.32508 20 2.72483 20H2V18H2.72483C5.52503 18 8.05579 16.3312 9.15885 13.7574L9.91203 12L9.15885 10.2426C8.05579 7.66878 5.52503 6 2.72483 6H2V4H2.72483C6.32508 4 9.57893 6.14557 10.9971 9.45473L11 9.46141L11.0029 9.45473C12.2513 6.5416 14.9224 4.53022 18 4.09051V2L23 5L18 8V6.11684C15.7266 6.53763 13.7737 8.0667 12.8412 10.2426L12.088 12L12.8412 13.7574C13.7737 15.9333 15.7266 17.4624 18 17.8832Z"/>',
  "stop": '<path d="M6 5H18C18.5523 5 19 5.44772 19 6V18C19 18.5523 18.5523 19 18 19H6C5.44772 19 5 18.5523 5 18V6C5 5.44772 5.44772 5 6 5Z"/>',
  "search": '<path d="M18.031 16.6168L22.3137 20.8995L20.8995 22.3137L16.6168 18.031C15.0769 19.263 13.124 20 11 20C6.032 20 2 15.968 2 11C2 6.032 6.032 2 11 2C15.968 2 20 6.032 20 11C20 13.124 19.263 15.0769 18.031 16.6168ZM16.0247 15.8748C17.2475 14.6146 18 12.8956 18 11C18 7.1325 14.8675 4 11 4C7.1325 4 4 7.1325 4 11C4 14.8675 7.1325 18 11 18C12.8956 18 14.6146 17.2475 15.8748 16.0247L16.0247 15.8748Z"/>',
  "info": '<path d="M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM12 20C16.4183 20 20 16.4183 20 12C20 7.58172 16.4183 4 12 4C7.58172 4 4 7.58172 4 12C4 16.4183 7.58172 20 12 20ZM11 7H13V9H11V7ZM11 11H13V17H11V11Z"/>',
  "image": '<path d="M2.9918 21C2.44405 21 2 20.5551 2 20.0066V3.9934C2 3.44476 2.45531 3 2.9918 3H21.0082C21.556 3 22 3.44495 22 3.9934V20.0066C22 20.5552 21.5447 21 21.0082 21H2.9918ZM20 15V5H4V19L14 9L20 15ZM20 17.8284L14 11.8284L6.82843 19H20V17.8284ZM8 11C6.89543 11 6 10.1046 6 9C6 7.89543 6.89543 7 8 7C9.10457 7 10 7.89543 10 9C10 10.1046 9.10457 11 8 11Z"/>',
  "font": '<path d="M11.246 15H4.75416L2.75416 20H0.600098L7.0001 4H9.0001L15.4001 20H13.246L11.246 15ZM10.446 13L8.0001 6.88516L5.55416 13H10.446ZM21.0001 12.5351V12H23.0001V20H21.0001V19.4649C20.4118 19.8052 19.7287 20 19.0001 20C16.791 20 15.0001 18.2091 15.0001 16C15.0001 13.7909 16.791 12 19.0001 12C19.7287 12 20.4118 12.1948 21.0001 12.5351ZM19.0001 18C20.1047 18 21.0001 17.1046 21.0001 16C21.0001 14.8954 20.1047 14 19.0001 14C17.8955 14 17.0001 14.8954 17.0001 16C17.0001 17.1046 17.8955 18 19.0001 18Z"/>',
  "document": '<path d="M21 8V20.9932C21 21.5501 20.5552 22 20.0066 22H3.9934C3.44495 22 3 21.556 3 21.0082V2.9918C3 2.45531 3.4487 2 4.00221 2H14.9968L21 8ZM19 9H14V4H5V20H19V9ZM8 7H11V9H8V7ZM8 11H16V13H8V11ZM8 15H16V17H8V15Z"/>',
  "data": '<path d="M4 8H20V5H4V8ZM14 19V10H10V19H14ZM16 19H20V10H16V19ZM8 19V10H4V19H8ZM3 3H21C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3Z"/>',
  "plus": '<path d="M11 11V5H13V11H19V13H13V19H11V13H5V11H11Z"/>',
  "minus": '<path d="M5 11V13H19V11H5Z"/>',
  "close": '<path d="M11.9997 10.5865L16.9495 5.63672L18.3637 7.05093L13.4139 12.0007L18.3637 16.9504L16.9495 18.3646L11.9997 13.4149L7.04996 18.3646L5.63574 16.9504L10.5855 12.0007L5.63574 7.05093L7.04996 5.63672L11.9997 10.5865Z"/>',
  "left": '<path d="M10.8284 12.0007L15.7782 16.9504L14.364 18.3646L8 12.0007L14.364 5.63672L15.7782 7.05093L10.8284 12.0007Z"/>',
  "right": '<path d="M13.1717 12.0007L8.22192 7.05093L9.63614 5.63672L16.0001 12.0007L9.63614 18.3646L8.22192 16.9504L13.1717 12.0007Z"/>',
  "up": '<path d="M11.9999 10.8284L7.0502 15.7782L5.63599 14.364L11.9999 8L18.3639 14.364L16.9497 15.7782L11.9999 10.8284Z"/>',
  "down": '<path d="M11.9999 13.1714L16.9497 8.22168L18.3639 9.63589L11.9999 15.9999L5.63599 9.63589L7.0502 8.22168L11.9999 13.1714Z"/>',
  "upload": '<path d="M3 19H21V21H3V19ZM13 5.82843V17H11V5.82843L4.92893 11.8995L3.51472 10.4853L12 2L20.4853 10.4853L19.0711 11.8995L13 5.82843Z"/>',
  "check": '<path d="M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z"/>',
  "file": '<path d="M9 2.00318V2H19.9978C20.5513 2 21 2.45531 21 2.9918V21.0082C21 21.556 20.5551 22 20.0066 22H3.9934C3.44476 22 3 21.5501 3 20.9932V8L9 2.00318ZM5.82918 8H9V4.83086L5.82918 8ZM11 4V9C11 9.55228 10.5523 10 10 10H5V20H19V4H11Z"/>',
  "copy": '<path d="M6.9998 6V3C6.9998 2.44772 7.44752 2 7.9998 2H19.9998C20.5521 2 20.9998 2.44772 20.9998 3V17C20.9998 17.5523 20.5521 18 19.9998 18H16.9998V20.9991C16.9998 21.5519 16.5499 22 15.993 22H4.00666C3.45059 22 3 21.5554 3 20.9991L3.0026 7.00087C3.0027 6.44811 3.45264 6 4.00942 6H6.9998ZM5.00242 8L5.00019 20H14.9998V8H5.00242ZM8.9998 6H16.9998V16H18.9998V4H8.9998V6Z"/>',
  "reset": '<path d="M18.5374 19.5674C16.7844 21.0831 14.4993 22 12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 14.1361 21.3302 16.1158 20.1892 17.7406L17 12H20C20 7.58172 16.4183 4 12 4C7.58172 4 4 7.58172 4 12C4 16.4183 7.58172 20 12 20C14.1502 20 16.1022 19.1517 17.5398 17.7716L18.5374 19.5674Z"/>',
  "grid": '<path d="M21 3C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H21ZM11 13H4V19H11V13ZM20 13H13V19H20V13ZM11 5H4V11H11V5ZM20 5H13V11H20V5Z"/>',
  "frame": '<path d="M8 3V5H4V9H2V3H8ZM2 21V15H4V19H8V21H2ZM22 21H16V19H20V15H22V21ZM22 9H20V5H16V3H22V9Z"/>',
  "link": '<path d="M18.3638 15.5355L16.9496 14.1213L18.3638 12.7071C20.3164 10.7545 20.3164 7.58866 18.3638 5.63604C16.4112 3.68341 13.2453 3.68341 11.2927 5.63604L9.87849 7.05025L8.46428 5.63604L9.87849 4.22182C12.6122 1.48815 17.0443 1.48815 19.778 4.22182C22.5117 6.95549 22.5117 11.3876 19.778 14.1213L18.3638 15.5355ZM15.5353 18.364L14.1211 19.7782C11.3875 22.5118 6.95531 22.5118 4.22164 19.7782C1.48797 17.0445 1.48797 12.6123 4.22164 9.87868L5.63585 8.46446L7.05007 9.87868L5.63585 11.2929C3.68323 13.2455 3.68323 16.4113 5.63585 18.364C7.58847 20.3166 10.7543 20.3166 12.7069 18.364L14.1211 16.9497L15.5353 18.364ZM14.8282 7.75736L16.2425 9.17157L9.17139 16.2426L7.75717 14.8284L14.8282 7.75736Z"/>',
  "play": '<path d="M19.376 12.4161L8.77735 19.4818C8.54759 19.635 8.23715 19.5729 8.08397 19.3432C8.02922 19.261 8 19.1645 8 19.0658V4.93433C8 4.65818 8.22386 4.43433 8.5 4.43433C8.59871 4.43433 8.69522 4.46355 8.77735 4.5183L19.376 11.584C19.6057 11.7372 19.6678 12.0477 19.5146 12.2774C19.478 12.3323 19.4309 12.3795 19.376 12.4161Z"/>',
  "pause": '<path d="M6 5H8V19H6V5ZM16 5H18V19H16V5Z"/>',
  "settings": '<path d="M3.33946 17.0002C2.90721 16.2515 2.58277 15.4702 2.36133 14.6741C3.3338 14.1779 3.99972 13.1668 3.99972 12.0002C3.99972 10.8345 3.3348 9.824 2.36353 9.32741C2.81025 7.71651 3.65857 6.21627 4.86474 4.99001C5.7807 5.58416 6.98935 5.65534 7.99972 5.072C9.01009 4.48866 9.55277 3.40635 9.4962 2.31604C11.1613 1.8846 12.8847 1.90004 14.5031 2.31862C14.4475 3.40806 14.9901 4.48912 15.9997 5.072C17.0101 5.65532 18.2187 5.58416 19.1346 4.99007C19.7133 5.57986 20.2277 6.25151 20.66 7.00021C21.0922 7.7489 21.4167 8.53025 21.6381 9.32628C20.6656 9.82247 19.9997 10.8336 19.9997 12.0002C19.9997 13.166 20.6646 14.1764 21.6359 14.673C21.1892 16.2839 20.3409 17.7841 19.1347 19.0104C18.2187 18.4163 17.0101 18.3451 15.9997 18.9284C14.9893 19.5117 14.4467 20.5941 14.5032 21.6844C12.8382 22.1158 11.1148 22.1004 9.49633 21.6818C9.55191 20.5923 9.00929 19.5113 7.99972 18.9284C6.98938 18.3451 5.78079 18.4162 4.86484 19.0103C4.28617 18.4205 3.77172 17.7489 3.33946 17.0002ZM8.99972 17.1964C10.0911 17.8265 10.8749 18.8227 11.2503 19.9659C11.7486 20.0133 12.2502 20.014 12.7486 19.9675C13.1238 18.8237 13.9078 17.8268 14.9997 17.1964C16.0916 16.5659 17.347 16.3855 18.5252 16.6324C18.8146 16.224 19.0648 15.7892 19.2729 15.334C18.4706 14.4373 17.9997 13.2604 17.9997 12.0002C17.9997 10.74 18.4706 9.5632 19.2729 8.6665C19.1688 8.4405 19.0538 8.21822 18.9279 8.00021C18.802 7.78219 18.667 7.57148 18.5233 7.36842C17.3457 7.61476 16.0911 7.43414 14.9997 6.80405C13.9083 6.17395 13.1246 5.17768 12.7491 4.03455C12.2509 3.98714 11.7492 3.98646 11.2509 4.03292C10.8756 5.17671 10.0916 6.17364 8.99972 6.80405C7.9078 7.43447 6.65245 7.61494 5.47428 7.36803C5.18485 7.77641 4.93463 8.21117 4.72656 8.66637C5.52881 9.56311 5.99972 10.74 5.99972 12.0002C5.99972 13.2604 5.52883 14.4372 4.72656 15.3339C4.83067 15.5599 4.94564 15.7822 5.07152 16.0002C5.19739 16.2182 5.3324 16.4289 5.47612 16.632C6.65377 16.3857 7.90838 16.5663 8.99972 17.1964ZM11.9997 15.0002C10.3429 15.0002 8.99972 13.6571 8.99972 12.0002C8.99972 10.3434 10.3429 9.00021 11.9997 9.00021C13.6566 9.00021 14.9997 10.3434 14.9997 12.0002C14.9997 13.6571 13.6566 15.0002 11.9997 15.0002ZM11.9997 13.0002C12.552 13.0002 12.9997 12.5525 12.9997 12.0002C12.9997 11.4479 12.552 11.0002 11.9997 11.0002C11.4474 11.0002 10.9997 11.4479 10.9997 12.0002C10.9997 12.5525 11.4474 13.0002 11.9997 13.0002Z"/>',
  "undo": '<path d="M5.82843 6.99955L8.36396 9.53509L6.94975 10.9493L2 5.99955L6.94975 1.0498L8.36396 2.46402L5.82843 4.99955H13C17.4183 4.99955 21 8.58127 21 12.9996C21 17.4178 17.4183 20.9996 13 20.9996H4V18.9996H13C16.3137 18.9996 19 16.3133 19 12.9996C19 9.68584 16.3137 6.99955 13 6.99955H5.82843Z"/>',
  "redo": '<path d="M18.1716 6.99955H11C7.68629 6.99955 5 9.68584 5 12.9996C5 16.3133 7.68629 18.9996 11 18.9996H20V20.9996H11C6.58172 20.9996 3 17.4178 3 12.9996C3 8.58127 6.58172 4.99955 11 4.99955H18.1716L15.636 2.46402L17.0503 1.0498L22 5.99955L17.0503 10.9493L15.636 9.53509L18.1716 6.99955Z"/>',
  "lock": '<path d="M19 10H20C20.5523 10 21 10.4477 21 11V21C21 21.5523 20.5523 22 20 22H4C3.44772 22 3 21.5523 3 21V11C3 10.4477 3.44772 10 4 10H5V9C5 5.13401 8.13401 2 12 2C15.866 2 19 5.13401 19 9V10ZM5 12V20H19V12H5ZM11 14H13V18H11V14ZM17 10V9C17 6.23858 14.7614 4 12 4C9.23858 4 7 6.23858 7 9V10H17Z"/>',
  "unlock": '<path d="M7 10H20C20.5523 10 21 10.4477 21 11V21C21 21.5523 20.5523 22 20 22H4C3.44772 22 3 21.5523 3 21V11C3 10.4477 3.44772 10 4 10H5V9C5 5.13401 8.13401 2 12 2C14.7405 2 17.1131 3.5748 18.2624 5.86882L16.4731 6.76344C15.6522 5.12486 13.9575 4 12 4C9.23858 4 7 6.23858 7 9V10ZM5 12V20H19V12H5ZM10 15H14V17H10V15Z"/>'
};
var iconNames = Object.freeze(Object.keys(shapes));
var icon = (name) => `<svg class="icon" focusable="false" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${Object.hasOwn(shapes, name) ? shapes[name] : shapes.file}</svg>`;

// standalone:rainbow/assets/js/control-options.js
import { ref as ref3, watch as watch2, computed } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";
var PlaybackButton = {
  props: { playing: Boolean, disabled: Boolean, label: String },
  emits: ["toggle"],
  setup() {
    return { ...useLocale(), icon };
  },
  template: `<button class="button" data-icon-position="only" type="button" :disabled="disabled" :aria-pressed="playing" :aria-label="label || t(playing?'일시 정지':'재생')" :title="label || t(playing?'일시 정지':'재생')" @click="$emit('toggle')" v-html="icon(playing?'pause':'play')"></button>`
};
var PreviewBackgroundControl = { props: { modelValue: { default: "dark" }, disabled: Boolean }, emits: ["update:modelValue"], setup: useLocale, template: `<label class="preview-background-control">{{t('미리보기 배경')}}<select class="select" :disabled="disabled" :aria-label="t('미리보기 배경')" :value="modelValue" @change="$emit('update:modelValue',$event.target.value)"><option value="light">{{t('밝게')}}</option><option value="dark">{{t('어둡게')}}</option></select></label>` };
var LabelSizeControl = { props: { modelValue: { default: "md" }, disabled: Boolean }, emits: ["update:modelValue"], setup: useLocale, template: `<label class="label-size-control">{{t('라벨 크기')}}<select class="select" :disabled="disabled" :aria-label="t('라벨 크기')" :value="modelValue" @change="$emit('update:modelValue',$event.target.value)"><option value="sm">0.75rem / 12px</option><option value="md">0.875rem / 14px · {{t('기본')}}</option></select></label>` };
var ControlOptions = { components: { LabelSizeControl }, setup() {
  return { ...useLocale(), size: ref3(""), labelSize: ref3("md"), text: ref3(""), choice: ref3("png"), icon, state: ref3("default"), count: ref3(0), variant: ref3("default"), width: ref3("fit"), pressed: ref3(false) };
}, template: `<div class="control-options group" :data-label-size="labelSize"><label-size-control v-model="labelSize"></label-size-control>
  <label>{{t('컨트롤 크기')}}<select class="select" :aria-label="t('컨트롤 크기')" v-model="size"><option value="">{{t('기본')}} · 2rem / 32px</option><option value="xs">xs · 1.5rem / 24px</option><option value="sm">sm · 1.75rem / 28px</option><option value="md">md · 2rem / 32px</option></select></label>
  <div class="control-size-example" :data-size="size"><input class="input" :aria-label="t('크기 예시 입력')" :placeholder="t('파일명')" v-model="text"><select class="select" :aria-label="t('크기 예시 선택')" v-model="choice"><option value="png">PNG</option><option value="svg">SVG</option></select><button class="button" type="button" @click="text='';choice='png'">{{t('초기화')}}</button></div>
  <h3 class="field-title">{{t('버튼')}}</h3>
  <label>{{t('버튼 너비')}}<select class="select" :aria-label="t('버튼 너비')" v-model="width"><option value="fit">{{t('축소 · 기본')}}</option><option value="fill">{{t('확장')}}</option></select></label>
  <div class="group" data-button-width-example><button class="button" type="button" :data-width="width" @click="count++">{{t('예시 확인')}}</button></div>
  <div class="group" data-direction="row" data-wrap="true"><label>{{t('버튼 상태')}}<select class="select" :aria-label="t('버튼 상태')" v-model="state"><option value="default">{{t('기본')}}</option><option value="disabled">{{t('비활성')}}</option><option value="busy">{{t('처리 중')}}</option></select></label><label>{{t('버튼 종류')}}<select class="select" :aria-label="t('버튼 종류')" v-model="variant"><option value="default">{{t('기본')}}</option><option value="primary">{{t('주요 동작')}}</option><option value="quiet">{{t('조용한 버튼')}}</option><option value="danger">{{t('주의 동작')}}</option></select></label></div>
  <label class="choice"><input type="checkbox" v-model="pressed">{{t('선택됨')}}</label>
  <div class="icon-button-examples group" data-direction="row" data-wrap="true" :data-size="size">
    <button v-for="position in ['none','start','end','only']" :key="position" type="button" class="button" :data-icon-position="position" :data-variant="variant" :aria-pressed="pressed?'true':null" :disabled="state!=='default'" :aria-busy="state==='busy'?'true':null" :aria-label="t(state==='busy'?'처리 중':'예시 확인')" @click="count++">
      <span v-if="position==='start'||position==='only'" class="control-icon" v-html="icon('check')"></span>
      <span v-if="position!=='only'" class="button-state" aria-hidden="true"><span :data-active="state!=='busy'">{{t('확인')}}</span><span :data-active="state==='busy'">{{t('처리 중')}}</span></span>
      <span v-if="position==='end'" class="control-icon" v-html="icon('right')"></span>
    </button>
  </div>
  <p class="field-description">{{t('문구만, 왼쪽 아이콘, 오른쪽 아이콘, 아이콘만 있는 버튼입니다. 처리 중은 표시 예시입니다.')}}</p>
  <p class="field-description" role="status">{{t('확인 횟수: {count}',{count})}}</p>
  <p class="field-description">{{t('크기는 화면 옵션입니다. 터치 환경에서도 선택한 크기를 유지합니다.')}}</p>
</div>` };
var UploadCard = {
  components: { StatusBadge },
  props: { id: String, label: String, describedby: String, accept: String, record: Object, disabled: Boolean, multiple: Boolean, maxBytes: { type: Number, default: DEFAULT_UPLOAD_MAX_BYTES, validator: (value) => Number.isSafeInteger(value) && value > 0 }, drop: { type: Boolean, default: true }, removable: { type: Boolean, default: true }, thumbnail: String, fit: { type: String, default: "contain", validator: (value) => ["contain", "cover"].includes(value) }, state: String, error: [String, Object], retryable: Boolean },
  emits: ["choose", "remove", "retry", "reject"],
  setup(props, { emit }) {
    const dragging = ref3(false), sizeError = ref3(null);
    const limit = computed(() => Number.isSafeInteger(props.maxBytes) && props.maxBytes > 0 ? props.maxBytes : DEFAULT_UPLOAD_MAX_BYTES);
    const visibleError = computed(() => sizeError.value || props.error);
    let dragDepth = 0;
    const resetDrag = () => {
      dragDepth = 0;
      dragging.value = false;
    };
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const receive = (files) => {
      if (props.disabled || !files.length) return;
      const selected = props.multiple ? files : files.slice(0, 1);
      sizeError.value = uploadSizeError(selected, limit.value);
      if (sizeError.value) {
        emit("reject", { reason: "size", files: selected, maxBytes: limit.value });
        return;
      }
      emit("choose", props.multiple ? selected : selected[0]);
    };
    watch2(() => [props.record, props.maxBytes], () => {
      sizeError.value = null;
    });
    watch2(() => [props.disabled, props.drop], resetDrag);
    return {
      ...useLocale(),
      icon,
      dragging,
      visibleError,
      limitLabel: computed(() => uploadLimitLabel(limit.value)),
      remove() {
        sizeError.value = null;
        emit("remove");
      },
      choose(event) {
        receive([...event.target.files]);
        event.target.value = "";
      },
      dragEnter(event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        if (!props.disabled && props.drop) {
          dragDepth++;
          dragging.value = true;
        }
      },
      dragOver(event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = props.disabled || !props.drop ? "none" : "copy";
      },
      dragLeave() {
        if (dragDepth > 0 && --dragDepth === 0) dragging.value = false;
      },
      dropFiles(event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        resetDrag();
        if (props.drop) receive([...event.dataTransfer.files]);
      }
    };
  },
  template: `<div class="file-item upload-card" :data-fit="fit" :data-drop="drop" :data-dragging="dragging || undefined" :aria-busy="state==='loading' || undefined" @dragenter="dragEnter" @dragover="dragOver" @dragleave="dragLeave" @drop="dropFiles">
    <input ref="input" class="visually-hidden" tabindex="-1" type="file" :id="id" :aria-label="t(label)" :aria-describedby="[describedby,id+'-limit',visibleError?id+'-error':''].filter(Boolean).join(' ') || undefined" :aria-invalid="visibleError?'true':undefined" :accept="accept" :disabled="disabled" :multiple="multiple" @change="choose">
    <button class="button upload-preview" data-variant="quiet" type="button" :disabled="disabled" :aria-label="t('{label} 선택',{label:t(label)})" :aria-describedby="[describedby,id+'-limit',visibleError?id+'-error':''].filter(Boolean).join(' ') || undefined" @click="$refs.input.click()">
      <img v-if="thumbnail || record?.image" class="upload-thumbnail" :src="thumbnail || record.url" alt="" draggable="false">
      <span v-else class="control-icon" aria-hidden="true" v-html="icon(record?'file':'upload')"></span>
    </button>
    <div class="file-detail"><p class="file-name" :title="record?.name || t('선택한 파일 없음')">{{record?.name || t('선택한 파일 없음')}}</p></div>
    <button v-if="record && removable" class="button upload-remove" data-icon-position="only" data-variant="quiet" type="button" :disabled="disabled" :aria-label="t('원본 제거')" @click="remove" v-html="icon('close')"></button>
  </div>
  <p class="field-description"><span v-if="$slots.metadata || record?.blob"><slot name="metadata" :record="record">{{numberLabel((record?.blob?.size || 0)/1024)}} KiB</slot> · </span><span :id="id+'-limit'">{{t('최대 {limit}',{limit:limitLabel})}}</span></p>
  <status-badge v-if="state" :state="state"></status-badge><p v-if="visibleError" class="field-error" :id="id+'-error'" role="alert">{{t(visibleError)}}</p><button v-if="retryable" class="button" type="button" :disabled="disabled" @click="$emit('retry')">{{t('다시 시도')}}</button>
  `
};

// standalone:rainbow/assets/js/dialog.js
var documents2 = /* @__PURE__ */ new WeakSet();
function initDialogs(document2 = globalThis.document) {
  if (documents2.has(document2)) return;
  documents2.add(document2);
  let pressed = null, released = null;
  const backdrop = (event) => {
    const dialog = event.target;
    if (!dialog?.matches?.("dialog.dialog[open]:modal") || event.button !== 0) return null;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom ? dialog : null;
  };
  document2.addEventListener("pointerdown", (event) => {
    pressed = backdrop(event);
    released = null;
  }, true);
  document2.addEventListener("pointerup", (event) => {
    released = backdrop(event);
  }, true);
  document2.addEventListener("pointercancel", () => {
    pressed = released = null;
  }, true);
  document2.addEventListener("click", (event) => {
    const dialog = backdrop(event), dismiss = dialog && dialog === pressed && dialog === released;
    pressed = released = null;
    if (!dismiss || event.defaultPrevented) return;
    if (typeof dialog.requestClose === "function") dialog.requestClose();
    else if (dialog.dispatchEvent(new document2.defaultView.Event("cancel", { cancelable: true })) && dialog.open) dialog.close();
  });
}
var alerts = /* @__PURE__ */ new WeakMap();
var alertSequence = 0;
function showAlert(message2, { title = t("알림"), label = t("확인"), width = "sm", document: doc = globalThis.document, trigger = doc.activeElement } = {}) {
  return showMessage(message2, { title, label, width, document: doc, trigger, confirm: false });
}
function showConfirm(message2, { title = t("확인"), confirmLabel = t("확인"), cancelLabel = t("취소"), width = "sm", danger = false, document: doc = globalThis.document, trigger = doc.activeElement } = {}) {
  return showMessage(message2, { title, label: confirmLabel, cancelLabel, width, danger, document: doc, trigger, confirm: true });
}
function showMessage(message2, { document: doc, ...options }) {
  initDialogs(doc);
  let state = alerts.get(doc);
  if (!state) {
    state = { queue: [], active: false };
    alerts.set(doc, state);
  }
  return new Promise((resolve) => {
    state.queue.push({ ...options, message: String(message2), resolve });
    present();
  });
  function present() {
    if (state.active || !state.queue.length) return;
    state.active = true;
    const entry = state.queue.shift(), id = "rainbow-alert-" + ++alertSequence;
    const dialog = doc.createElement("dialog");
    dialog.className = "dialog";
    dialog.dataset.width = ["sm", "md", "lg", "full"].includes(entry.width) ? entry.width : "sm";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-labelledby", id + "-title");
    dialog.setAttribute("aria-describedby", id + "-message");
    const header = doc.createElement("header");
    header.className = "dialog-header";
    const heading = doc.createElement("h2");
    heading.className = "dialog-title";
    heading.id = id + "-title";
    heading.textContent = entry.title;
    header.append(heading);
    const main = doc.createElement("div");
    main.className = "dialog-main";
    const content = doc.createElement("div");
    content.className = "dialog-content";
    const text = doc.createElement("p");
    text.className = "dialog-message";
    text.id = id + "-message";
    text.textContent = entry.message;
    content.append(text);
    main.append(content);
    const footer = doc.createElement("footer");
    footer.className = "dialog-footer";
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "button";
    button.textContent = entry.label;
    button.autofocus = !entry.confirm;
    if (entry.confirm) {
      const cancel = doc.createElement("button");
      cancel.type = "button";
      cancel.className = "button";
      cancel.textContent = entry.cancelLabel;
      cancel.autofocus = true;
      cancel.addEventListener("click", () => dialog.close("cancel"));
      footer.append(cancel);
      if (entry.danger) button.dataset.variant = "danger";
    }
    button.addEventListener("click", () => dialog.close("confirm"));
    footer.append(button);
    dialog.append(header, main, footer);
    doc.body.append(dialog);
    dialog.addEventListener("close", () => {
      dialog.remove();
      state.active = false;
      if (entry.trigger?.isConnected && !entry.trigger.matches(":disabled")) entry.trigger.focus({ preventScroll: true });
      entry.resolve(entry.confirm ? dialog.returnValue === "confirm" : void 0);
      queueMicrotask(present);
    }, { once: true });
    dialog.showModal();
  }
}

// standalone:rainbow/assets/js/download.js
function downloadName(value) {
  return String(value ?? "").normalize("NFC").replace(/[\\/<>:"|?*\u0000-\u001f\u007f]/g, "-").replace(/^\.+/, "").trim() || "download";
}
function download(blob, name, { signal } = {}) {
  if (signal?.aborted) throw new DOMException("작업을 취소했습니다.", "AbortError");
  if (!(blob instanceof Blob) || blob.size === 0) throw new TypeError("저장할 파일이 비어 있습니다.");
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  let started = false;
  try {
    link.href = url;
    link.download = downloadName(name);
    link.hidden = true;
    document.body.append(link);
    link.click();
    started = true;
  } finally {
    link.remove();
    if (started) setTimeout(() => URL.revokeObjectURL(url), 3e4);
    else URL.revokeObjectURL(url);
  }
}
function exportFilename(value, { fallback = "export", extension, extensions = [extension] } = {}) {
  if (!/^[a-z0-9]+$/i.test(extension || "")) throw new TypeError("Invalid export extension");
  const strip = (value2) => {
    let name2 = String(value2 ?? "").normalize("NFC").trim();
    while (extensions.some((ext) => name2.toLowerCase().endsWith("." + ext.toLowerCase()))) name2 = name2.slice(0, name2.lastIndexOf(".")).trim();
    return name2.replace(/[\\/<>:"|?*\u0000-\u001f\u007f]/g, "-").replace(/^\.+|[. ]+$/g, "");
  };
  let name = strip(value) || strip(fallback) || "export";
  let bytes = 0;
  name = Array.from(name).slice(0, 80).filter((char) => {
    bytes += new TextEncoder().encode(char).length;
    return bytes <= 240;
  }).join("").replace(/[. ]+$/g, "");
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = "_" + name;
  return name + "." + extension.toLowerCase();
}

// standalone:rainbow/assets/js/select-dropdown.js
var documents3 = /* @__PURE__ */ new WeakMap();
function initSelectDropdowns(document2 = globalThis.document) {
  if (documents3.has(document2)) return;
  const controls = /* @__PURE__ */ new Map();
  documents3.set(document2, controls);
  let sequence = 0;
  function enhance(select) {
    if (controls.has(select) || !select.isConnected || select.closest("template,[data-dropdown-view]")) return;
    const dropdownKey = select.dataset.dropdownSourceKey ||= "dropdown-" + Math.random().toString(36).slice(2);
    let stale = select.nextElementSibling;
    while (stale?.matches?.("details.dropdown[data-dropdown-source-key]") && stale.dataset.dropdownSourceKey === dropdownKey) {
      stale.dataset.dropdownStale = "";
      stale = stale.nextElementSibling;
    }
    const details = document2.createElement("details");
    details.className = "dropdown";
    details.dataset.dropdownSelect = "";
    details.dataset.dropdownView = "";
    details.dataset.dropdownSourceKey = dropdownKey;
    const trigger = document2.createElement("summary");
    trigger.className = "select";
    trigger.id = "rainbow-select-trigger-" + ++sequence;
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    const caption = document2.createElement("span");
    caption.className = "dropdown-label";
    trigger.append(caption);
    const panel = document2.createElement("div");
    panel.className = "dropdown-panel";
    panel.id = trigger.id + "-list";
    panel.setAttribute("role", "listbox");
    trigger.setAttribute("aria-controls", panel.id);
    details.append(trigger, panel);
    select.after(details);
    const saved = { tabindex: select.getAttribute("tabindex"), ariaHidden: select.getAttribute("aria-hidden") };
    select.setAttribute("data-dropdown-source", "");
    select.setAttribute("aria-hidden", "true");
    select.tabIndex = -1;
    let disposed = false, queued = false, active = -1, signature = "", search = "", searchedAt = 0;
    const restores = /* @__PURE__ */ new Map();
    const hook = (node, property) => {
      if (Object.hasOwn(node, property)) return;
      let proto = Object.getPrototypeOf(node), descriptor;
      while (proto && !(descriptor = Object.getOwnPropertyDescriptor(proto, property))) proto = Object.getPrototypeOf(proto);
      if (!descriptor?.set) return;
      Object.defineProperty(node, property, { configurable: true, get() {
        return descriptor.get.call(this);
      }, set(value) {
        descriptor.set.call(this, value);
        schedule();
      } });
      const list = restores.get(node) || [];
      list.push(property);
      restores.set(node, list);
    };
    const options = () => [...select.options];
    const disabled = (option) => option.disabled || option.parentElement?.disabled;
    const available = () => options().filter((o) => !disabled(o) && !o.hidden && !o.parentElement?.hidden).map((o) => o.index);
    function schedule() {
      if (queued || disposed) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (!disposed) sync();
      });
    }
    function highlight(index, scroll = true) {
      active = index;
      [...panel.querySelectorAll('[role="option"]')].forEach((item) => item.toggleAttribute("data-active", item.id === panel.id + "-" + active));
      if (details.open && active >= 0) {
        const item = document2.getElementById(panel.id + "-" + active);
        if (item) {
          trigger.setAttribute("aria-activedescendant", item.id);
          if (scroll) {
            const top = item.offsetTop, bottom = top + item.offsetHeight;
            if (top < panel.scrollTop) panel.scrollTop = top;
            else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
          }
        }
      } else trigger.removeAttribute("aria-activedescendant");
    }
    function close(restore = false) {
      details.open = false;
      active = -1;
      trigger.removeAttribute("aria-activedescendant");
      if (restore) trigger.focus({ preventScroll: true });
    }
    function choose(index) {
      const option = select.options[index];
      if (select.matches(":disabled") || !option || disabled(option)) return;
      const before = options().filter((o) => o.selected).map((o) => o.index).join(",");
      if (select.multiple) option.selected = !option.selected;
      else select.selectedIndex = index;
      if (!select.multiple) close(true);
      sync();
      const after = options().filter((o) => o.selected).map((o) => o.index).join(",");
      if (before !== after || select.dataset.repeatable === "true") {
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    function sync() {
      if (!select.isConnected) {
        dispose();
        return;
      }
      if (details.previousSibling !== select) select.after(details);
      const list = options(), present = new Set(list), locked = select.matches(":disabled");
      for (const option of list) hook(option, "selected");
      for (const [node, props] of restores) if (node !== select && !present.has(node)) {
        for (const prop of props) delete node[prop];
        restores.delete(node);
      }
      details.hidden = select.hidden || select.style.display === "none";
      trigger.style.cssText = select.style.cssText;
      trigger.style.removeProperty("display");
      if (select.hasAttribute("data-size")) details.dataset.size = select.dataset.size;
      else details.removeAttribute("data-size");
      if (select.hasAttribute("data-font")) details.dataset.font = select.dataset.font;
      else details.removeAttribute("data-font");
      trigger.tabIndex = locked ? -1 : Number(saved.tabindex ?? 0);
      trigger.setAttribute("aria-disabled", String(locked));
      trigger.setAttribute("aria-expanded", String(details.open));
      if (locked && details.open) close();
      for (const attr of ["aria-describedby", "aria-invalid", "aria-required", "data-size", "data-boundary"]) {
        const value = select.getAttribute(attr);
        if (value === null) trigger.removeAttribute(attr);
        else trigger.setAttribute(attr, value);
      }
      if (select.required) trigger.setAttribute("aria-required", "true");
      const labels = [...select.labels || []].map((label) => [...label.childNodes].filter((n) => n !== select && n !== details).map((n) => n.textContent).join("").trim()).filter(Boolean);
      const name = select.getAttribute("aria-label") || labels.join(" ") || select.title;
      const labelledby = select.getAttribute("aria-labelledby");
      for (const target of [trigger, panel]) if (labelledby) target.setAttribute("aria-labelledby", labelledby);
      else target.removeAttribute("aria-labelledby");
      trigger.setAttribute("aria-label", name || (document2.documentElement.lang.startsWith("en") ? "Choose an option" : "항목 선택"));
      panel.setAttribute("aria-label", trigger.getAttribute("aria-label"));
      panel.setAttribute("aria-multiselectable", String(select.multiple));
      const text = list.filter((o) => o.selected).map((o) => o.label).join(", ");
      if (caption.textContent !== text) caption.textContent = text || " ";
      trigger.title = text;
      const next = details.open ? JSON.stringify(list.map((o) => [o.label, o.value, o.selected, !!disabled(o), o.hidden || o.parentElement.hidden, o.parentElement.tagName === "OPTGROUP" ? o.parentElement.label : ""])) : "";
      if (details.open && next !== signature) {
        signature = next;
        const fragment = document2.createDocumentFragment();
        let group = null, container = fragment;
        list.forEach((option) => {
          const index = option.index, parent = option.parentElement;
          if (parent !== group) {
            container = fragment;
            if (parent.tagName === "OPTGROUP") {
              container = document2.createElement("div");
              container.className = "dropdown-group";
              container.setAttribute("role", "group");
              container.setAttribute("aria-label", parent.label);
              container.hidden = parent.hidden || [...parent.children].every((option2) => option2.hidden);
              const title = document2.createElement("div");
              title.className = "dropdown-group-label";
              title.setAttribute("aria-hidden", "true");
              title.textContent = parent.label;
              container.append(title);
              fragment.append(container);
            }
            group = parent;
          }
          const item = document2.createElement("button");
          item.type = "button";
          item.tabIndex = -1;
          item.id = panel.id + "-" + index;
          item.setAttribute("role", "option");
          item.setAttribute("aria-selected", String(option.selected));
          item.disabled = !!disabled(option);
          item.hidden = option.hidden || option.parentElement.hidden;
          item.title = option.label;
          const label = document2.createElement("span");
          label.className = "dropdown-label";
          label.textContent = option.label;
          item.append(label);
          item.addEventListener("pointerdown", (e) => e.preventDefault());
          item.addEventListener("click", () => choose(index));
          container.append(item);
        });
        panel.replaceChildren(fragment);
      }
      if (details.open) {
        const items = available();
        if (!items.includes(active)) active = items.includes(select.selectedIndex) ? select.selectedIndex : items[0] ?? -1;
        highlight(active, false);
      }
    }
    function key(event) {
      if (event.isComposing || select.matches(":disabled") || event.ctrlKey || event.metaKey || event.altKey) return;
      const items = available();
      if (!items.length) return;
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        if (!details.open) {
          details.open = true;
          active = select.selectedIndex;
        }
        sync();
        const at = items.indexOf(active);
        highlight(event.key === "Home" ? items[0] : event.key === "End" ? items.at(-1) : items[Math.max(0, Math.min(items.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]);
      } else if (details.open && ["Enter", " "].includes(event.key)) {
        event.preventDefault();
        choose(active);
      } else if (event.key === "Tab") {
        close();
      } else if (event.key.length === 1 && event.key !== " ") {
        event.preventDefault();
        const now = Date.now();
        search = now - searchedAt > 700 ? "" : search;
        searchedAt = now;
        search += event.key.toLocaleLowerCase();
        const query = [...search].every((c) => c === search[0]) ? search[0] : search;
        const at = items.indexOf(active), ordered = [...items.slice(at + 1), ...items.slice(0, at + 1)];
        const found = ordered.find((i) => select.options[i].label.trim().toLocaleLowerCase().startsWith(query));
        if (found !== void 0) {
          details.open = true;
          highlight(found);
        }
      }
    }
    details.addEventListener("rainbow-dropdown-prepare", sync);
    trigger.addEventListener("keydown", key);
    trigger.addEventListener("click", (e) => {
      if (select.matches(":disabled")) e.preventDefault();
    });
    details.addEventListener("toggle", () => {
      trigger.setAttribute("aria-expanded", String(details.open));
      if (details.open) {
        sync();
        highlight(active >= 0 ? active : select.selectedIndex >= 0 ? select.selectedIndex : available()[0] ?? -1);
      } else {
        active = -1;
        signature = "";
        panel.replaceChildren();
        trigger.removeAttribute("aria-activedescendant");
      }
    });
    select.addEventListener("input", schedule);
    select.addEventListener("change", schedule);
    const invalid = (e) => {
      e.preventDefault();
      trigger.focus();
      trigger.setAttribute("aria-invalid", "true");
    };
    select.addEventListener("invalid", invalid);
    const focus = () => trigger.focus();
    select.addEventListener("focus", focus);
    function dispose() {
      disposed = true;
      controls.delete(select);
      details.remove();
      for (const [node, props] of restores) for (const prop of props) delete node[prop];
      select.removeAttribute("data-dropdown-source");
      for (const [name, value] of [["tabindex", saved.tabindex], ["aria-hidden", saved.ariaHidden]]) if (value === null) select.removeAttribute(name);
      else select.setAttribute(name, value);
      select.removeEventListener("input", schedule);
      select.removeEventListener("change", schedule);
      select.removeEventListener("invalid", invalid);
      select.removeEventListener("focus", focus);
    }
    for (const prop of ["value", "selectedIndex"]) hook(select, prop);
    controls.set(select, { sync, schedule, dispose, trigger });
    sync();
  }
  const scan = (node) => {
    if (node.nodeType !== 1) return;
    if (node.matches("select")) enhance(node);
    if (!node.closest("[data-dropdown-view]")) node.querySelectorAll("select").forEach(enhance);
  };
  document2.querySelectorAll("select").forEach(enhance);
  new MutationObserver((records) => {
    let removed = false;
    for (const record of records) {
      if (record.target.nodeType === 1 && record.target.closest("[data-dropdown-view]")) continue;
      if (record.type === "childList") {
        record.addedNodes.forEach(scan);
        if ([...record.removedNodes].some((n) => n.nodeType === 1 && (n.matches("select") || n.querySelector("select")))) removed = true;
      }
      const source = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const select = source?.closest("select");
      if (select) controls.get(select)?.schedule();
      const labels = new Set([source?.closest("label")].filter(Boolean));
      if (record.type === "childList") for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node.nodeType !== 1) continue;
        if (node.matches("label")) labels.add(node);
        node.querySelectorAll("label").forEach((label) => labels.add(label));
      }
      for (const label of labels) controls.get(label.control || document2.getElementById(label.htmlFor))?.schedule();
      if (record.attributeName === "for" && record.oldValue) controls.get(document2.getElementById(record.oldValue))?.schedule();
      if (source === document2.documentElement && record.attributeName === "lang") controls.forEach((c) => c.schedule());
      if (source?.matches("fieldset")) source.querySelectorAll("select").forEach((s) => controls.get(s)?.schedule());
    }
    if (removed) {
      for (const [select, control] of controls) if (!select.isConnected) control.dispose();
    }
  }).observe(document2.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ["disabled", "hidden", "selected", "label", "value", "aria-label", "aria-labelledby", "aria-describedby", "aria-invalid", "required", "data-size", "data-boundary", "data-font", "lang", "style", "for", "id", "title"] });
  document2.addEventListener("reset", () => setTimeout(() => controls.forEach((c) => c.schedule()), 0), true);
  document2.addEventListener("click", (event) => {
    const label = event.target.closest("label");
    if (!label || event.target.closest("[data-dropdown-view]")) return;
    const select = label.control, control = controls.get(select);
    if (control) {
      event.preventDefault();
      if (!select.matches(":disabled")) control.trigger.focus();
    }
  });
  document2.addEventListener("generator-language-change", () => controls.forEach((c) => c.schedule()));
}

// standalone:rainbow/assets/js/dropdown.js
var documents4 = /* @__PURE__ */ new WeakSet();
function initDropdowns(document2 = globalThis.document) {
  if (documents4.has(document2)) return;
  documents4.add(document2);
  initSelectDropdowns(document2);
  const selector = "details.dropdown";
  const generatedTitles2 = /* @__PURE__ */ new WeakMap();
  const updateTitle = (event) => {
    const item = event.target.closest?.(".dropdown > summary,.dropdown-panel button,.dropdown-panel a,.dropdown-group-label,.dropdown-shortcut");
    if (!item || item.hasAttribute("title") && item.title !== generatedTitles2.get(item)) return;
    const title = item.textContent.trim();
    if (item.title !== title) item.title = title;
    generatedTitles2.set(item, title);
  };
  document2.addEventListener("pointerover", updateTitle);
  document2.addEventListener("focusin", updateTitle);
  const opened = () => [...document2.querySelectorAll(selector + "[open]")];
  const summary = (details) => details.querySelector(":scope > summary");
  let pointerDetails = null;
  document2.addEventListener("pointerdown", (event) => {
    pointerDetails = event.target.closest?.(selector + "[open]") || null;
  }, true);
  document2.addEventListener("pointerup", () => {
    pointerDetails = null;
  }, true);
  document2.addEventListener("pointercancel", () => {
    pointerDetails = null;
  }, true);
  function close(details, restore = false) {
    details.open = false;
    details.removeAttribute("data-positioned");
    if (restore) summary(details)?.focus({ preventScroll: true });
  }
  new MutationObserver((records) => {
    for (const { target } of records) if (target.matches?.('.dropdown > summary[aria-disabled="true"]')) close(target.parentElement);
  }).observe(document2.documentElement, { subtree: true, attributes: true, attributeFilter: ["aria-disabled"] });
  function position(details) {
    const panel = details.querySelector(":scope > .dropdown-panel"), trigger = summary(details);
    if (!panel || !trigger) return;
    const viewport = document2.defaultView.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const width = viewport?.width || document2.documentElement.clientWidth;
    const height = viewport?.height || document2.documentElement.clientHeight;
    const rect = trigger.getBoundingClientRect(), margin = cssLength(panel, "--dropdown-viewport-gutter", "--layout-floating-gutter"), gap = cssLength(panel, "--dropdown-offset", "--layout-floating-offset");
    if (rect.bottom < top || rect.top > top + height || rect.right < left || rect.left > left + width) {
      close(details, details.contains(document2.activeElement));
      return;
    }
    panel.style.maxWidth = Math.max(0, width - margin * 2) + "px";
    panel.style.maxHeight = Math.max(0, height - margin * 2) + "px";
    if (details.hasAttribute("data-dropdown-select")) panel.style.minWidth = Math.min(rect.width, width - margin * 2) + "px";
    const box = panel.getBoundingClientRect();
    const below = Math.max(0, top + height - rect.bottom - gap - margin);
    const above = Math.max(0, rect.top - top - gap - margin);
    const up = box.height > below && above > below;
    const available = up ? above : below;
    panel.style.maxHeight = available + "px";
    const x = details.dataset.align === "end" ? rect.right - box.width : rect.left;
    panel.style.left = Math.max(left + margin, Math.min(x, left + width - margin - box.width)) + "px";
    panel.style.top = (up ? rect.top - gap - Math.min(box.height, available) : rect.bottom + gap) + "px";
    details.setAttribute("data-positioned", "");
  }
  document2.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!details.matches?.(selector)) return;
    if (details.open && summary(details)?.getAttribute("aria-disabled") === "true") {
      close(details);
      return;
    }
    if (details.open) {
      details.dispatchEvent(new Event("rainbow-dropdown-prepare"));
      opened().forEach((other) => {
        if (other !== details) close(other);
      });
      position(details);
    } else details.removeAttribute("data-positioned");
  }, true);
  document2.addEventListener("click", (event) => {
    const disabledTrigger = event.target.closest?.('.dropdown > summary[aria-disabled="true"]');
    if (disabledTrigger) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    for (const details of opened()) {
      if (!details.contains(event.target)) {
        close(details);
        continue;
      }
      const action = event.target.closest(".dropdown-panel button, .dropdown-panel a[href]");
      if (action && !details.hasAttribute("data-dropdown-select") && !action.disabled && action.getAttribute("aria-disabled") !== "true") {
        close(details, true);
      }
    }
  }, true);
  document2.addEventListener("focusin", (event) => {
    opened().forEach((details) => {
      if (details !== pointerDetails && !details.contains(event.target)) close(details);
    });
  });
  document2.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    const details = event.target.closest(selector + "[open]");
    if (details) {
      event.preventDefault();
      event.stopPropagation();
      close(details, true);
    }
  });
  const reposition = (event) => {
    if (event?.target?.closest?.(".dropdown-panel")) return;
    opened().forEach(position);
  };
  document2.addEventListener("scroll", reposition, true);
  document2.defaultView.addEventListener("resize", reposition);
  document2.defaultView.visualViewport?.addEventListener("resize", reposition);
  document2.defaultView.visualViewport?.addEventListener("scroll", reposition);
  opened().forEach(position);
}

// standalone:rainbow/assets/js/editing-contract.js
var checked = /* @__PURE__ */ new WeakSet();
function assertFieldEditor(editor) {
  if (checked.has(editor)) return editor;
  for (const key of ["project", "effective", "drafts"]) if (!(key in editor)) throw new TypeError(`RDS editor requires ${key}`);
  for (const key of ["field", "visible", "enabled", "errorText", "input", "commit", "cancel", "immediate"]) if (typeof editor[key] !== "function") throw new TypeError(`RDS editor requires ${key}()`);
  checked.add(editor);
  return editor;
}
function historyDirection(event) {
  const key = event.key?.toLowerCase();
  if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || !["z", "y"].includes(key) || event.target?.closest?.("input,textarea,select,[contenteditable]") || event.target?.ownerDocument?.querySelector("dialog[open]")) return null;
  return key === "y" || event.shiftKey ? "redo" : "undo";
}
function preserveHistoryDraft(event) {
  if (event.button === 0) event.preventDefault();
}

// standalone:rainbow/assets/js/editing-patterns.js
import { ref as ref4, computed as computed2, nextTick as nextTick2, onMounted as onMounted2, onBeforeUnmount, watch as watch3 } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";

// standalone:rainbow/assets/js/color.js
var hex = (channels) => "#" + channels.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
function parseColor(raw) {
  const text = String(raw).trim();
  const format = /^rgb\(/i.test(text) ? "rgb" : /^hsl\(/i.test(text) ? "hsl" : "hex";
  if (format === "hex") {
    let value = text.replace(/^#/, "");
    if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) return { error: "3자리 또는 6자리 HEX 코드를 입력하세요.", code: "color.hex" };
    if (value.length === 3) value = [...value].map((n) => n + n).join("");
    return { value: "#" + value.toLowerCase() };
  }
  const body = text.match(/^(?:rgb|hsl)\((.*)\)$/i)?.[1]?.trim();
  const parts = body?.includes(",") ? body.split(",").map((s2) => s2.trim()) : body?.split(/\s+/);
  const fail = () => format === "rgb" ? { error: "RGB는 0–255 사이의 정수 세 개를 입력하세요.", code: "color.rgb" } : { error: "HSL은 0–360의 색상각과 0–100%의 채도·명도를 입력하세요.", code: "color.hsl" };
  if (!parts || parts.length !== 3) return fail();
  if (format === "rgb") {
    if (parts.some((p) => !/^\d+$/.test(p) || Number(p) > 255)) return fail();
    return { value: hex(parts.map(Number)) };
  }
  if (!/^\d+(?:\.\d+)?$/.test(parts[0]) || parts.slice(1).some((p) => !/^\d+(?:\.\d+)?%$/.test(p))) return fail();
  let [h2, s, l] = parts.map((p) => parseFloat(p));
  if (h2 > 360 || s > 100 || l > 100) return fail();
  h2 = h2 % 360 / 60;
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h2 % 2 - 1)), m = l - c / 2;
  const rgb = h2 < 1 ? [c, x, 0] : h2 < 2 ? [x, c, 0] : h2 < 3 ? [0, c, x] : h2 < 4 ? [0, x, c] : h2 < 5 ? [x, 0, c] : [c, 0, x];
  return { value: hex(rgb.map((n) => (n + m) * 255)) };
}
function formatColor(value, format) {
  if (format === "hex") return value;
  const channels = value.slice(1).match(/../g).map((n) => parseInt(n, 16));
  if (format === "rgb") return channels.join(", ");
  const [r, g, b] = channels.map((n) => n / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let h2 = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h2 = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  }
  const round = (n) => Number(n.toFixed(3));
  return `${round(h2)}, ${round(s * 100)}%, ${round(l * 100)}%`;
}
var colorRaw = (text, format) => format === "hex" ? text : `${format}(${text})`;
function colorDraft(raw, format) {
  const match = String(raw).match(new RegExp("^" + format + "\\((.*)\\)$", "is"));
  if (match) return match[1];
  const parsed = parseColor(raw);
  return parsed.error ? String(raw) : format === "hex" && !/^(rgb|hsl)\(/i.test(raw) ? String(raw) : formatColor(parsed.value, format);
}

// standalone:rainbow/assets/js/definition.js
var types = /* @__PURE__ */ new Set(["text", "textarea", "number", "color", "checkbox", "select", "radio", "object", "list", "asset"]);
var reserved = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
var isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function conditionMatches(condition, values) {
  if (!condition) return true;
  if (condition.all) return condition.all.every((item) => conditionMatches(item, values));
  if (condition.any) return condition.any.some((item) => conditionMatches(item, values));
  const value = values[condition.field];
  if ("equals" in condition) return value === condition.equals;
  if ("notEquals" in condition) return value !== condition.notEquals;
  return condition.in.includes(value);
}
function validateCondition(condition, ids) {
  if (!isRecord(condition)) throw new Error("조건은 객체여야 합니다.");
  const keys = Object.keys(condition);
  if (keys.length === 1 && ["all", "any"].includes(keys[0])) {
    const children = condition[keys[0]];
    if (!Array.isArray(children) || !children.length) throw new Error("빈 조건 묶음은 사용할 수 없습니다.");
    children.forEach((item) => validateCondition(item, ids));
    return;
  }
  const operators = ["equals", "notEquals", "in"].filter((key) => key in condition);
  if (keys.length !== 2 || operators.length !== 1 || !ids.has(condition.field)) throw new Error("지원하지 않는 조건 또는 필드 참조입니다.");
  if (operators[0] === "in" && (!Array.isArray(condition.in) || !condition.in.length)) throw new Error("in 조건에 선택지를 지정하세요.");
}
function validateDefinition(definition, parse2) {
  if (!isRecord(definition) || !Array.isArray(definition.panel?.groups) || !isRecord(definition.output?.default)) throw new Error("생성기 정의의 패널과 출력을 확인하세요.");
  const fields = definition.panel.groups.flatMap((group) => {
    if (!Array.isArray(group.fields)) throw new Error("그룹의 필드 목록을 확인하세요.");
    return group.fields;
  });
  const ids = /* @__PURE__ */ new Set();
  function schema(field, nested = false) {
    if (!isRecord(field) || !types.has(field.type)) throw new Error("지원하지 않는 필드 유형입니다.");
    if (!nested && (typeof field.id !== "string" || !/^[A-Za-z][\w-]*$/.test(field.id) || reserved.has(field.id) || ids.has(field.id))) throw new Error("필드 ID가 없거나 중복되었습니다: " + field.id);
    if (!nested) ids.add(field.id);
    if (field.commitMode !== void 0 && (!["text", "textarea"].includes(field.type) || !["auto", "explicit"].includes(field.commitMode))) throw new Error("commitMode는 텍스트 필드의 auto 또는 explicit이어야 합니다.");
    if (field.type === "number") {
      for (const key of ["min", "max", "step"]) if (field[key] != null && !Number.isFinite(field[key])) throw new Error("숫자 범위가 유효하지 않습니다.");
      if (field.step != null && field.step <= 0 || field.min != null && field.max != null && field.min > field.max) throw new Error("숫자 범위와 step을 확인하세요.");
    }
    if (["select", "radio"].includes(field.type) && (!Array.isArray(field.options) || !field.options.length)) throw new Error("선택지를 지정하세요.");
    if (field.options) {
      for (const option of field.options) if (option.group !== void 0 && (field.type !== "select" || typeof option.group !== "string" || !option.group.trim())) throw new Error("선택 그룹은 select 옵션의 비어 있지 않은 문자열이어야 합니다.");
      const values = field.options.map((option) => option.value);
      if (values.some((v) => !["string", "number", "boolean"].includes(typeof v)) || new Set(values).size !== values.length) throw new Error("선택지 값이 없거나 중복되었습니다.");
    }
    if (field.type === "object") {
      if (!isRecord(field.properties) || !Object.keys(field.properties).length) throw new Error("복합 입력 속성을 지정하세요.");
      for (const [key, child] of Object.entries(field.properties)) {
        if (reserved.has(key)) throw new Error("사용할 수 없는 속성입니다.");
        schema(child, true);
      }
    }
    if (field.type === "list") {
      schema(field.items, true);
      if (!Number.isInteger(field.maxItems) || field.maxItems < 1) throw new Error("목록의 최대 개수를 지정하세요.");
    }
    if (field.ui?.formatSelect !== void 0 && (field.type !== "color" || typeof field.ui.formatSelect !== "boolean")) throw new Error("색상 입력의 formatSelect는 불리언이어야 합니다.");
    if (field.ui?.clearable !== void 0 && (field.type !== "text" || typeof field.ui.clearable !== "boolean")) throw new Error("텍스트 입력의 clearable은 불리언이어야 합니다.");
    for (const key of ["prefix", "suffix"]) if (field.ui?.[key] !== void 0 && (field.type !== "text" || typeof field.ui[key] !== "string")) throw new Error("텍스트 입력의 prefix와 suffix는 문자열이어야 합니다.");
    for (const key of ["iconStart", "iconEnd"]) if (field.ui?.[key] !== void 0 && (field.type !== "text" || typeof field.ui[key] !== "string")) throw new Error("입력 아이콘 이름은 문자열이어야 합니다.");
    if (field.ui?.boundary !== void 0 && (!["text", "number", "select", "textarea"].includes(field.type) || !["surface", "visible"].includes(field.ui.boundary))) throw new Error("지원하지 않는 입력 경계 옵션입니다.");
    if (field.ui?.labelSize !== void 0 && !["sm", "md"].includes(field.ui.labelSize)) throw new Error("지원하지 않는 라벨 크기입니다.");
    if (field.ui?.font !== void 0 && (!["text", "textarea", "select"].includes(field.type) || !["text", "code"].includes(field.ui.font))) throw new Error("지원하지 않는 입력 글자체 옵션입니다.");
    for (const [key, allowed] of Object.entries({ wrap: ["soft", "off"], height: ["default", "fill"] })) if (field.ui?.[key] !== void 0 && (field.type !== "textarea" || !allowed.includes(field.ui[key]))) throw new Error("지원하지 않는 textarea 옵션입니다.");
    if (field.ui?.spellcheck !== void 0 && (field.type !== "textarea" || typeof field.ui.spellcheck !== "boolean")) throw new Error("spellcheck는 불리언이어야 합니다.");
    if (field.ui?.resize !== void 0 && (field.type !== "textarea" || !["vertical", "none"].includes(field.ui.resize))) throw new Error("textarea의 resize는 vertical 또는 none이어야 합니다.");
    if (field.ui?.size && !["xs", "sm", "md"].includes(field.ui.size)) throw new Error("지원하지 않는 컨트롤 크기입니다.");
    if (field.ui?.direction && !["column", "row"].includes(field.ui.direction)) throw new Error("지원하지 않는 라벨 배치입니다.");
    if (!nested && parse2(field, field.default).error) throw new Error("기본값이 유효하지 않습니다: " + field.id);
  }
  fields.forEach((field) => schema(field));
  const groupIds = definition.panel.groups.map((group) => group.id).filter((id) => id != null);
  if (new Set(groupIds).size !== groupIds.length) throw new Error("그룹 ID가 중복되었습니다.");
  for (const field of fields) for (const key of ["visibleWhen", "enabledWhen"]) if (field[key]) validateCondition(field[key], ids);
  for (const preset of definition.presets || []) for (const [id, value] of Object.entries(preset.values)) {
    const field = fields.find((f) => f.id === id);
    if (!field || parse2(field, value).error) throw new Error("프리셋 값이 유효하지 않습니다: " + id);
  }
  if (definition.output.formats && (!Array.isArray(definition.output.formats) || !definition.output.formats.includes(definition.output.default.format))) throw new Error("기본 출력 형식이 지원 목록에 없습니다.");
  return definition;
}

// standalone:rainbow/assets/js/editor.js
var clone = (value) => JSON.parse(JSON.stringify(value));
var equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function parse(field, raw) {
  const result = parseValue(field, raw);
  if (result.error && !result.code) result.code = "invalid-" + field.type;
  return result;
}
function storedType(field, value) {
  if (value === null) return field.nullable || field.type === "asset";
  if (field.type === "object") return isRecord(value) && Object.entries(field.properties).every(([key, child]) => storedType(child, value[key]));
  if (field.type === "list") return Array.isArray(value) && value.every((item) => storedType(field.items, item));
  if (field.type === "number") return typeof value === "number";
  if (field.type === "checkbox") return typeof value === "boolean";
  if (field.options) return field.options.some((option) => option.value === value);
  return typeof value === "string";
}
function parseValue(field, raw) {
  if (field.nullable && (raw === null || raw === "")) return { value: null };
  if (field.type === "asset") return raw === null || typeof raw === "string" && /^asset-[\w-]+$/.test(raw) ? { value: raw } : { error: "파일을 다시 선택하세요.", code: "asset" };
  if (field.type === "object") {
    if (!isRecord(raw) || Object.keys(raw).length !== Object.keys(field.properties).length) return { error: "입력 내용을 확인하세요.", code: "object" };
    const value = {};
    for (const [key, child] of Object.entries(field.properties)) {
      const result = parse(child, raw[key]);
      if (result.error) return { ...result, path: [key, ...result.path || []], labels: [child.label || key, ...result.labels || []], error: (child.label || key) + ": " + result.error };
      value[key] = result.value;
    }
    return { value };
  }
  if (field.type === "list") {
    if (!Array.isArray(raw) || raw.length < (field.minItems || 0) || raw.length > field.maxItems) return { error: "목록 개수를 확인하세요.", code: "list" };
    if (field.unique && new Set(raw.map((item) => JSON.stringify(item))).size !== raw.length) return { error: "중복된 항목을 제거하세요.", code: "list.unique" };
    const value = [];
    const ids = /* @__PURE__ */ new Set();
    for (const item of raw) {
      const result = parse(field.items, item);
      if (result.error) return result;
      if (field.key) {
        const id = result.value[field.key];
        if (typeof id !== "string" || !id || ids.has(id)) return { error: "목록을 다시 불러오세요.", code: "item-id" };
        ids.add(id);
      }
      value.push(result.value);
    }
    return { value };
  }
  if (field.type === "number") {
    const text = String(raw).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return { error: "숫자를 입력하세요.", code: "number.syntax" };
    const value = Number(text);
    if (!Number.isFinite(value)) return { error: "숫자를 입력하세요.", code: "number.finite" };
    if (value < field.min || value > field.max) {
      const message2 = field.min != null && field.max != null ? `${field.min}–${field.max} 사이의 숫자를 입력하세요.` : field.min != null ? `${field.min} 이상의 숫자를 입력하세요.` : `${field.max} 이하의 숫자를 입력하세요.`;
      return { error: message2, code: "number.range", params: { min: field.min, max: field.max } };
    }
    const steps = (value - (field.min ?? 0)) / (field.step ?? 1);
    if (Math.abs(steps - Math.round(steps)) > 1e-7) return { error: `${field.step ?? 1} 단위로 입력하세요.`, code: "number.step", params: { step: field.step ?? 1 } };
    return { value };
  }
  if (field.type === "color") return parseColor(raw);
  if (field.type === "checkbox") return typeof raw === "boolean" ? { value: raw } : { error: "선택 상태를 확인하세요.", code: "boolean" };
  if (field.options) return field.options.some((option) => option.value === raw) ? { value: raw } : { error: "사용 가능한 항목을 선택하세요.", code: "option" };
  if (typeof raw !== "string") return { error: "텍스트를 입력하세요.", code: "text.type" };
  if (field.required && !raw.trim()) return { error: "내용을 입력하세요.", code: "text.required" };
  if (field.maxLength && [...raw].length > field.maxLength) return { error: `${field.maxLength}자 이내로 입력하세요.`, code: "text.length", params: { max: field.maxLength } };
  return { value: raw };
}
var Editor = class {
  constructor(definition, notify = () => {
  }, options = {}) {
    validateDefinition(definition, parse);
    this.options = options;
    this.transaction = null;
    this.definition = definition;
    this.fields = definition.panel.groups.flatMap((group) => group.fields);
    this.lookup = Object.fromEntries(this.fields.map((field) => [field.id, field]));
    this.defaults = { values: Object.fromEntries(this.fields.map((field) => [field.id, clone(field.default)])), output: clone(definition.output.default) };
    this.project = clone(this.defaults);
    this.drafts = {};
    this.errors = {};
    this.history = [];
    this.future = [];
    this.events = [];
    this.sequence = 0;
    this.notify = notify;
    this.saved = JSON.stringify(this.project);
  }
  visible(id, values = this.project.values) {
    const condition = this.lookup[id]?.visibleWhen;
    return conditionMatches(condition, values);
  }
  enabled(id, values = this.effective) {
    return !this.lookup[id]?.disabled && conditionMatches(this.lookup[id]?.enabledWhen, values);
  }
  field(id, values = this.project.values) {
    return { ...this.lookup[id], ...this.options.resolveField?.(id, values) };
  }
  validateValues(values) {
    const checked2 = {}, errors = {};
    for (const field of this.fields) {
      const result = parse(this.field(field.id, values), values[field.id]);
      if (result.error) errors[field.id] = result;
      else checked2[field.id] = result.value;
    }
    Object.assign(errors, this.options.validate?.(checked2) || {});
    return { values: checked2, errors };
  }
  beginTransaction(ids, reason = "compound") {
    if (this.transaction) throw new Error("진행 중인 묶음 편집을 먼저 마치세요.");
    if (!this.settle()) return false;
    if (!ids.length || ids.some((id) => !this.lookup[id] || this.lookup[id].readonly || !this.enabled(id))) return false;
    this.transaction = { ids: [...new Set(ids)], reason };
    return true;
  }
  commitTransaction() {
    if (!this.transaction) return this.settle();
    const { ids, reason } = this.transaction;
    const next = clone(this.project.values);
    for (const id of ids) next[id] = this.drafts[id]?.raw ?? next[id];
    const result = this.validateValues(next);
    if (Object.keys(result.errors).length) {
      this.errors = result.errors;
      this.notify();
      return false;
    }
    const changes = ids.filter((id) => !equal(this.project.values[id], result.values[id])).map((id) => ({ fieldId: id, previousValue: this.project.values[id], value: result.values[id] }));
    if (changes.length) this.remember();
    this.project.values = result.values;
    this.drafts = {};
    this.errors = {};
    this.transaction = null;
    this.emit("field:commit", { reason, changes });
    return true;
  }
  cancelTransaction() {
    if (!this.transaction) return false;
    this.transaction = null;
    this.drafts = {};
    this.errors = {};
    this.emit("field:cancel", { reason: "compound" });
    return true;
  }
  errorText(id) {
    const error = this.errors[id];
    return error ? this.options.formatError?.(id, error) || formatIssue(error) : "";
  }
  get effective() {
    if (this.transaction) {
      const next = clone(this.project.values);
      for (const id of this.transaction.ids) if (this.field(id).commitMode !== "explicit") next[id] = this.drafts[id]?.raw ?? next[id];
      const result = this.validateValues(next);
      return Object.keys(result.errors).length ? clone(this.project.values) : result.values;
    }
    const values = clone(this.project.values);
    for (const [id, session] of Object.entries(this.drafts)) {
      if (this.field(id).commitMode === "explicit") continue;
      const parsed = parse(this.field(id), session.raw);
      if (!parsed.error) values[id] = parsed.value;
    }
    for (const field of this.fields) if (!this.visible(field.id, values)) values[field.id] = this.project.values[field.id];
    return values;
  }
  get dirty() {
    return JSON.stringify(this.project) !== this.saved || Object.keys(this.drafts).length > 0;
  }
  refreshErrors() {
    if (!Object.keys(this.errors).length) return;
    const candidate = clone(this.project.values);
    for (const [id, session] of Object.entries(this.drafts)) candidate[id] = session.raw;
    const checked2 = clone(this.project.values), syntaxErrors = {};
    for (const field of this.fields) {
      const result = parse(this.field(field.id, candidate), candidate[field.id]);
      if (result.error) syntaxErrors[field.id] = result;
      else checked2[field.id] = result.value;
    }
    const current = { ...this.options.validate?.(checked2) || {}, ...syntaxErrors };
    for (const id of Object.keys(this.errors)) {
      if (this.errors[id]?.code === "field.explicit" && this.drafts[id]) continue;
      if (this.visible(id, candidate) && current[id]) this.errors[id] = current[id];
      else delete this.errors[id];
    }
  }
  emit(type, detail = {}) {
    this.events.unshift({ type, ...clone(detail) });
    this.events.length = Math.min(40, this.events.length);
    this.notify({ type, ...detail });
  }
  input(id, raw, source = "input") {
    const field = this.field(id);
    if (!this.lookup[id] || field.readonly || !this.enabled(id) || this.transaction && !this.transaction.ids.includes(id)) return;
    if (!this.drafts[id]) {
      this.drafts[id] = { transactionId: "edit-" + ++this.sequence, previousValue: clone(this.project.values[id]), raw, source };
      this.emit("field:begin", { fieldId: id, transactionId: this.drafts[id].transactionId });
    }
    this.drafts[id].raw = raw;
    const parsed = parse(field, raw);
    this.refreshErrors();
    this.emit(parsed.error ? "field:invalid" : field.commitMode === "explicit" ? "field:draft" : "field:preview", { fieldId: id, transactionId: this.drafts[id].transactionId, ...parsed.error ? { error: parsed.error, code: parsed.code } : { value: parsed.value } });
  }
  remember() {
    this.history.push(clone(this.project));
    if (this.history.length > 40) this.history.shift();
    this.future = [];
  }
  commit(id, reason = "blur") {
    if (this.field(id).commitMode === "explicit" && reason !== "apply") return false;
    if (this.transaction) return true;
    const session = this.drafts[id];
    if (!session) return true;
    const parsed = parse(this.field(id), session.raw);
    if (parsed.error) {
      this.errors[id] = parsed;
      this.emit("field:invalid", { fieldId: id, error: parsed.error, code: parsed.code, showError: true });
      return false;
    }
    const candidate = { ...this.project.values, [id]: parsed.value };
    const issues = this.options.validate?.(candidate) || {};
    if (Object.keys(issues).length) {
      Object.assign(this.errors, issues);
      this.notify();
      return false;
    }
    const previousValue = this.project.values[id];
    if (!equal(previousValue, parsed.value)) this.remember();
    this.project.values[id] = parsed.value;
    delete this.drafts[id];
    delete this.errors[id];
    this.refreshErrors();
    for (const key of Object.keys(this.drafts)) if (!this.visible(key)) this.cancel(key);
    this.emit("field:commit", { transactionId: session.transactionId, reason, changes: [{ fieldId: id, previousValue, value: parsed.value }] });
    return true;
  }
  cancel(id) {
    if (this.transaction) return this.cancelTransaction();
    if (!this.drafts[id]) return false;
    const transactionId = this.drafts[id].transactionId;
    delete this.drafts[id];
    this.refreshErrors();
    this.emit("field:cancel", { fieldId: id, transactionId });
    return true;
  }
  immediate(id, value) {
    this.input(id, value, "selection");
    return this.commit(id, "selection");
  }
  settle() {
    const pending2 = Object.keys(this.drafts).filter((id) => this.field(id).commitMode === "explicit");
    if (pending2.length) {
      for (const id of pending2) this.errors[id] ??= { error: "변경 내용을 적용하거나 취소하세요.", code: "field.explicit" };
      this.notify();
      return false;
    }
    if (this.transaction) return this.commitTransaction();
    const hadErrors = Object.keys(this.errors).length > 0;
    let valid = true;
    const errors = {};
    for (const field of this.fields) {
      if (!this.visible(field.id, this.effective)) continue;
      const raw = this.drafts[field.id]?.raw ?? this.project.values[field.id];
      const result = parse(this.field(field.id), raw);
      if (result.error) {
        errors[field.id] = result;
        valid = false;
      }
    }
    const candidate = clone(this.project.values);
    for (const [id, session] of Object.entries(this.drafts)) if (this.visible(id, this.effective)) {
      const result = parse(this.field(id), session.raw);
      if (!result.error) candidate[id] = result.value;
    }
    const issues = this.options.validate?.(candidate) || {};
    Object.assign(errors, issues);
    this.errors = errors;
    if (Object.keys(issues).length) valid = false;
    if (!valid) {
      this.notify();
      return false;
    }
    for (const id of Object.keys(this.drafts)) {
      if (this.visible(id, this.effective)) {
        if (!this.commit(id, "action")) return false;
      } else this.cancel(id);
    }
    if (hadErrors) this.notify();
    return true;
  }
  patch(values, reason = "preset") {
    if (!this.settle()) return false;
    if (Object.keys(values).some((id) => !this.lookup[id])) return false;
    const result = this.validateValues({ ...this.project.values, ...values });
    if (Object.keys(result.errors).length) {
      this.errors = result.errors;
      this.notify();
      return false;
    }
    const next = result.values;
    if (!equal(next, this.project.values)) this.remember();
    this.project.values = next;
    this.errors = {};
    this.emit("project:change", { reason });
    return true;
  }
  reset() {
    this.transaction = null;
    this.drafts = {};
    this.errors = {};
    if (!equal(this.project, this.defaults)) this.remember();
    this.project = clone(this.defaults);
    this.emit("project:change", { reason: "reset" });
  }
  validOutput(output) {
    if (!isRecord(output)) return false;
    const spec = this.definition.output;
    if (spec.formats && !spec.formats.includes(output.format)) return false;
    if (spec.scales && !spec.scales.includes(output.scale)) return false;
    if (!spec.formats && "format" in spec.default && output.format !== spec.default.format) return false;
    if (!spec.scales && "scale" in spec.default && ![1, 2].includes(output.scale)) return false;
    return Object.keys(output).length === Object.keys(spec.default).length && Object.keys(spec.default).every((key) => typeof output[key] === typeof spec.default[key]);
  }
  setOutput(output) {
    if (!this.settle()) return false;
    if (!this.validOutput(output)) return false;
    if (!equal(output, this.project.output)) this.remember();
    this.project.output = clone(output);
    this.emit("project:change", { reason: "output" });
    return true;
  }
  undo() {
    if (this.transaction) {
      this.cancelTransaction();
      return;
    }
    const pending2 = Object.keys(this.drafts);
    if (pending2.length) {
      pending2.forEach((id) => this.cancel(id));
      return;
    }
    if (!this.history.length) return;
    this.future.push(clone(this.project));
    this.project = this.history.pop();
    this.errors = {};
    this.emit("history:undo");
  }
  redo() {
    if (Object.keys(this.drafts).length || !this.future.length) return;
    this.history.push(clone(this.project));
    this.project = this.future.pop();
    this.errors = {};
    this.emit("history:redo");
  }
  serialize(assets = {}) {
    if (!this.settle()) throw new Error("입력 오류를 먼저 수정하세요.");
    return { format: "minguhong-generator-project", formatVersion: 1, generatorId: this.definition.id, generatorVersion: "0.1.0-test", stateVersion: this.definition.stateVersion || 1, project: clone(this.project), assets };
  }
  validateFile(data) {
    if (!data || data.format !== "minguhong-generator-project" || data.formatVersion !== 1 || data.stateVersion !== (this.definition.stateVersion || 1) || data.generatorId !== this.definition.id) throw new Error("이 생성기에서 지원하는 작업 파일이 아닙니다.");
    const values = data.project?.values, output = data.project?.output;
    if (!values || typeof values !== "object" || Array.isArray(values) || Object.keys(values).length !== this.fields.length) throw new Error("작업 파일의 형식을 확인해주세요.");
    const checked2 = {};
    for (const field of this.fields) {
      const value = values[field.id];
      if (!storedType(field, value)) throw new ValidationError({ error: "입력 내용을 확인하세요.", labels: [field.label] });
      const result = parse(this.field(field.id, values), value);
      if (result.error) throw new ValidationError({ ...result, labels: [field.label, ...result.labels || []] });
      checked2[field.id] = result.value;
    }
    if (!this.validOutput(output)) throw new Error("출력 설정을 확인하세요.");
    if (!this.definition.assets && Object.keys(data.assets ?? {}).length) throw new Error("이 생성기에서 지원하는 작업 파일이 아닙니다.");
    const issues = this.options.validate?.(checked2) || {};
    if (Object.keys(issues).length) throw new ValidationError(typeof Object.values(issues)[0] === "string" ? { error: Object.values(issues)[0] } : Object.values(issues)[0]);
    return { values: checked2, output: clone(output) };
  }
  load(project, { undoable = false } = {}) {
    if (undoable) {
      if (!equal(this.project, project)) this.remember();
    } else {
      this.history = [];
      this.future = [];
    }
    this.transaction = null;
    this.project = clone(project);
    this.drafts = {};
    this.errors = {};
    this.markSaved();
    this.emit("project:load");
  }
  markSaved() {
    this.saved = JSON.stringify(this.project);
    this.notify();
  }
};

// standalone:rainbow/assets/js/field-input.js
function fieldInput(field, editor) {
  const rangeKeys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"];
  let rangeKeyHeld = false;
  const input = (event) => {
    if (!locked(event) && !event.isComposing) editor.input(field.id, event.target.value, event.target.type);
  };
  const compositionEnd = (event) => !locked(event) && editor.input(field.id, event.target.value, "text");
  const locked = (event) => editor.enabled?.(field.id) === false || !!event?.target?.matches?.(":disabled");
  const explicit = () => editor.field(field.id).commitMode === "explicit";
  const commit = (event) => !locked(event) && !explicit() && editor.commit(field.id);
  const apply = (event) => !locked(event) && editor.commit(field.id, "apply");
  const cancel = (event) => {
    rangeKeyHeld = false;
    return !locked(event) && editor.cancel(field.id);
  };
  const rangeChange = (event) => {
    if (!rangeKeyHeld) commit(event);
  };
  const rangeKeyUp = (event) => {
    if (rangeKeys.includes(event.key)) {
      rangeKeyHeld = false;
      commit(event);
    }
  };
  const rangeBlur = (event) => {
    rangeKeyHeld = false;
    commit(event);
  };
  const numberKeyUp = (event) => {
    if (!event.isComposing && ["ArrowUp", "ArrowDown"].includes(event.key)) commit(event);
  };
  const key = (event) => {
    if (locked(event) || event.isComposing || event.target.type === "color") return;
    if (event.target.type === "range" && rangeKeys.includes(event.key)) rangeKeyHeld = true;
    if (event.key === "Escape" && cancel()) {
      event.preventDefault();
      event.stopPropagation();
    } else if (field.type === "number" && event.target.type === "text" && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const raw = editor.drafts[field.id]?.raw ?? editor.project.values[field.id];
      const currentField = editor.field(field.id);
      const parsed = parse(currentField, raw);
      const base = parsed.error ? editor.effective[field.id] : parsed.value;
      const step = currentField.step ?? 1, origin2 = currentField.min ?? 0;
      const direction = event.key === "ArrowUp" ? 1 : -1;
      const index = (base - origin2) / step;
      const nextIndex = direction > 0 ? Math.floor(index + 1e-7) + 1 : Math.ceil(index - 1e-7) - 1;
      const next = Number((origin2 + nextIndex * step).toFixed(8));
      if (next >= (currentField.min ?? -Infinity) && next <= (currentField.max ?? Infinity)) {
        editor.input(field.id, String(next), "keyboard");
      }
    } else if (event.key === "Enter" && field.type !== "textarea" && !explicit()) {
      event.preventDefault();
      editor.commit(field.id, "enter");
    }
  };
  return { input, compositionEnd, commit, apply, cancel, key, rangeChange, rangeKeyUp, rangeBlur, numberKeyUp };
}

// standalone:rainbow/assets/js/editing-patterns.js
var ItemList = {
  props: { items: Array, modelValue: [String, Number], label: String, disabled: Boolean, reorderable: Boolean, removable: Boolean, removeLabel: { default: "삭제" }, minItems: { default: 0 }, appearance: { default: "default" } },
  emits: ["update:modelValue", "move", "remove"],
  setup(props, { emit }) {
    const root = ref4(null);
    function focus(id) {
      nextTick2(() => [...root.value.querySelectorAll("[data-item-select]")].find((e) => e.dataset.itemSelect === String(id))?.focus());
    }
    function move(item, index, delta) {
      if (props.disabled || index + delta < 0 || index + delta >= props.items.length) return;
      emit("move", { id: item.id, index, delta });
      focus(item.id);
    }
    function remove(item, index) {
      if (props.disabled || props.items.length <= props.minItems || item.removable === false) return;
      const next = props.items[index + 1] || props.items[index - 1];
      emit("remove", { id: item.id, index });
      if (next) focus(next.id);
    }
    return { ...useLocale(), icon, root, move, remove };
  },
  template: `<ul class="item-list" :hidden="!items?.length" :data-appearance="appearance" ref="root" :aria-label="t(label)"><li v-for="(item,index) in items" :key="item.id"><button type="button" class="button item-select" :data-item-select="item.id" :disabled="disabled || item.disabled" :aria-pressed="modelValue===item.id" :title="item.title" @click="$emit('update:modelValue',item.id)"><span v-if="appearance==='card'" class="item-media"><img v-if="item.thumbnail" :src="item.thumbnail" alt=""><span v-else class="control-icon" v-html="icon('image')"></span></span><img v-else-if="item.thumbnail" :src="item.thumbnail" alt=""><span class="item-copy"><span>{{item.title}}</span><small v-if="item.description">{{item.description}}</small></span></button><div class="group" data-direction="row" data-wrap="true"><button v-if="reorderable" type="button" class="button" :data-icon-position="appearance==='card'?'only':undefined" :data-variant="appearance==='card'?'quiet':undefined" :disabled="disabled||index===0" :aria-label="item.title+' '+t('위로')" @click="move(item,index,-1)"><span v-if="appearance==='card'" class="control-icon" v-html="icon('up')"></span><template v-else>{{t('위로')}}</template></button><button v-if="reorderable" type="button" class="button" :data-icon-position="appearance==='card'?'only':undefined" :data-variant="appearance==='card'?'quiet':undefined" :disabled="disabled||index===items.length-1" :aria-label="item.title+' '+t('아래로')" @click="move(item,index,1)"><span v-if="appearance==='card'" class="control-icon" v-html="icon('down')"></span><template v-else>{{t('아래로')}}</template></button><button v-if="removable" type="button" class="button item-remove" :data-icon-position="appearance==='card'?'only':undefined" :data-variant="appearance==='card'?'quiet':undefined" :disabled="disabled||items.length<=minItems||item.removable===false" :aria-label="item.title+' '+t(removeLabel)" @click="remove(item,index)"><span v-if="appearance==='card'" class="control-icon" v-html="icon('close')"></span><template v-else>{{t(removeLabel)}}</template></button><slot name="actions" :item="item" :index="index"></slot></div></li></ul>`
};
var NumberPart = {
  props: ["parentId", "partKey", "field", "editor", "revision", "change"],
  setup(props) {
    const adapter = {
      get drafts() {
        props.revision;
        return { [props.partKey]: { raw: props.editor.drafts[props.parentId]?.raw?.[props.partKey] ?? props.editor.project.values[props.parentId][props.partKey] } };
      },
      get project() {
        return { values: props.editor.project.values[props.parentId] };
      },
      get effective() {
        return props.editor.effective[props.parentId];
      },
      field() {
        return props.field;
      },
      enabled() {
        return props.editor.enabled(props.parentId) && !props.field.disabled;
      },
      input(key, value2) {
        props.change(key, value2);
      },
      commit() {
        return props.editor.commit(props.parentId);
      },
      cancel() {
        return props.editor.cancel(props.parentId);
      }
    };
    const value = computed2(() => {
      props.revision;
      return adapter.drafts[props.partKey].raw;
    });
    const invalid = computed2(() => {
      props.revision;
      return !!props.editor.errors[props.parentId];
    });
    return { ...useLocale(), value, invalid, ...fieldInput({ id: props.partKey, type: "number" }, adapter) };
  },
  template: `<label class="number-part" :for="'compound-'+parentId+'-'+partKey"><span>{{t(field.label||partKey)}}</span><span class="input-unit"><input class="input number-input" :id="'compound-'+parentId+'-'+partKey" type="text" inputmode="decimal" role="spinbutton" :aria-valuemin="field.min" :aria-valuemax="field.max" :aria-valuenow="value!=null&&Number.isFinite(Number(value))&&value!==''?Number(value):undefined" :aria-invalid="invalid?'true':undefined" :aria-describedby="parentId+'-compound-help '+parentId+'-compound-error'" :disabled="field.disabled" :readonly="field.readonly" :value="value" @input="input" @compositionend="compositionEnd" @blur="commit" @keydown="key" @keyup="numberKeyUp"><span v-if="field.unit" class="field-unit">{{t(field.unit)}}</span></span></label>`
};
var NumberGroup = {
  components: { NumberPart },
  props: { field: Object, editor: Object, revision: Number, direction: { default: "row" }, linked: Boolean, linkable: Boolean, transform: Function },
  emits: ["update:linked"],
  setup(props) {
    const language = useLocale();
    const resolved = computed2(() => {
      props.revision;
      return props.editor.field(props.field.id, props.editor.effective);
    });
    const disabled = computed2(() => {
      props.revision;
      return !props.editor.enabled(props.field.id);
    });
    const visible = computed2(() => {
      props.revision;
      return props.editor.visible(props.field.id, props.editor.effective);
    });
    function change(key, value) {
      if (disabled.value || resolved.value.readonly) return;
      const id = props.field.id, previous = props.editor.drafts[id]?.raw ?? props.editor.project.values[id];
      let next = { ...previous, [key]: value };
      if (props.linked && props.transform) next = props.transform(next, key, value, props.editor.project.values[id]);
      props.editor.input(id, next);
    }
    const error = computed2(() => {
      props.revision;
      language.locale.value;
      return props.editor.errorText(props.field.id);
    });
    return { ...language, resolved, disabled, visible, change, error };
  },
  template: `<fieldset v-show="visible" class="number-group" :disabled="disabled" :data-field="field.id" :data-size="resolved.ui?.size" :data-label-size="resolved.ui?.labelSize"><legend>{{t(resolved.label)}}</legend><div class="number-parts" :data-direction="direction"><number-part v-for="(child,key) in resolved.properties" :key="key" :parent-id="field.id" :part-key="key" :field="{...child,readonly:child.readonly || resolved.readonly}" :editor="editor" :revision="revision" :change="change"></number-part></div><button v-if="linkable" type="button" class="button" :disabled="resolved.readonly" :aria-pressed="linked" @click="$emit('update:linked',!linked)">{{t('값 연결')}}</button><p v-show="resolved.description" class="field-description" :id="field.id+'-compound-help'">{{t(resolved.description||'')}}</p><p v-show="error" class="field-error" :id="field.id+'-compound-error'" role="status">{{error}}</p><slot></slot></fieldset>`
};
var ValueOverride = {
  props: { id: String, label: String, custom: Boolean, disabled: Boolean, inheritedLabel: { default: "기본값 사용" }, effective: [String, Number], source: String },
  emits: ["update:custom"],
  setup: useLocale,
  template: `<fieldset class="value-override group" :disabled="disabled"><legend>{{t(label)}}</legend><div class="field" data-direction="row"><label class="field-label" :for="id+'-mode'">{{t('값 설정')}}</label><div class="field-main"><select class="select" :id="id+'-mode'" :aria-describedby="id+'-effective'" :value="custom?'custom':'inherit'" @change="$emit('update:custom',$event.target.value==='custom')"><option value="inherit">{{t(inheritedLabel)}}</option><option value="custom">{{t('직접 지정')}}</option></select><p class="field-description" :id="id+'-effective'">{{t('적용값')}}: <bdi>{{effective ?? t('미기록')}}</bdi><span v-if="source"> · {{t(source)}}</span></p></div></div><slot :custom="custom"></slot><button v-if="custom" type="button" class="button" @click="$emit('update:custom',false)">{{t('기본값으로 복원')}}</button></fieldset>`
};
var HoldCompare = {
  props: { label: { default: "누르는 동안 기본값 비교" }, text: { default: "기본값 비교" }, disabled: Boolean },
  emits: ["update:active"],
  setup(props, { emit }) {
    const active = ref4(false);
    let owner = null;
    function start(id) {
      if (props.disabled || owner !== null) return;
      owner = id;
      active.value = true;
      emit("update:active", true);
    }
    function end() {
      if (owner === null) return;
      owner = null;
      active.value = false;
      emit("update:active", false);
    }
    function down(e) {
      if (e.button !== 0 || !e.isPrimary) return;
      start(e.pointerId);
      if (owner === e.pointerId) e.currentTarget.setPointerCapture(e.pointerId);
    }
    function key(e) {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        end();
      } else if ([" ", "Enter"].includes(e.key)) {
        e.preventDefault();
        if (e.type === "keydown" && !e.repeat) start(e.key);
        else if (e.type === "keyup" && owner === e.key) end();
      }
    }
    const hidden = () => {
      if (document.hidden) end();
    };
    onMounted2(() => {
      window.addEventListener("blur", end);
      document.addEventListener("visibilitychange", hidden);
    });
    onBeforeUnmount(() => {
      end();
      window.removeEventListener("blur", end);
      document.removeEventListener("visibilitychange", hidden);
    });
    watch3(() => props.disabled, (value) => {
      if (value) end();
    });
    return { ...useLocale(), active, down, key, end };
  },
  template: `<button type="button" class="button hold-compare" :disabled="disabled" :aria-label="t(label)" :aria-pressed="active" @pointerdown.prevent="down" @pointerup="end" @pointercancel="end" @lostpointercapture="end" @blur="end" @keydown="key" @keyup="key" @contextmenu.prevent>{{t(text)}}</button>`
};

// standalone:rainbow/assets/js/export-preview.js
import { ref as ref5, onMounted as onMounted3, onBeforeUnmount as onBeforeUnmount2 } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";
var previews = /* @__PURE__ */ new Map();
var publishExportFrame = (id, source, options) => previews.get(id)?.paint(source, options);
var resetExportPreview = (id) => previews.get(id)?.reset();
var setExportPreviewResult = (id, blob) => previews.get(id)?.result(blob);
var isExportPreviewOpen = (id) => previews.get(id)?.active() ?? false;
var ExportPreview = {
  props: { id: { type: String, required: true }, label: { default: "내보내기 미리보기" }, transparency: { type: Boolean, default: false } },
  emits: ["refresh", "play"],
  setup(props, { emit }) {
    const language = useLocale(), root = ref5(null), canvas = ref5(null), video = ref5(null), url = ref5(""), kind = ref5(""), transparent = ref5(false), streaming = ref5(false);
    let dialog, observer, lastPaint = -Infinity, objectUrl = "";
    const active = () => !!dialog?.open && !document.hidden;
    const release = () => {
      video.value?.pause();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = "";
      url.value = "";
      kind.value = "";
    };
    const reset = () => {
      release();
      transparent.value = false;
      streaming.value = false;
      lastPaint = -Infinity;
    };
    const controller = { active, reset, paint(source, options = {}) {
      if (!active() || url.value || !source?.width || !source?.height) return;
      transparent.value = options.transparent === true;
      streaming.value = true;
      const now = performance.now();
      if (now - lastPaint < 50) return;
      lastPaint = now;
      const scale = Math.min(1, 640 / Math.max(source.width, source.height));
      const width = Math.max(1, Math.round(source.width * scale)), height = Math.max(1, Math.round(source.height * scale));
      const target = canvas.value;
      if (!target) return;
      if (target.width !== width) target.width = width;
      if (target.height !== height) target.height = height;
      const context = target.getContext("2d");
      context.clearRect(0, 0, width, height);
      context.drawImage(source, 0, 0, width, height);
      const mirror = options.mirror;
      if (mirror && mirror !== source) {
        const ctx = mirror.getContext("2d");
        ctx.clearRect(0, 0, mirror.width, mirror.height);
        const fit = Math.min(mirror.width / source.width, mirror.height / source.height);
        ctx.drawImage(source, (mirror.width - source.width * fit) / 2, (mirror.height - source.height * fit) / 2, source.width * fit, source.height * fit);
      }
    }, result(blob) {
      const alpha = streaming.value ? transparent.value : props.transparency;
      reset();
      if (!active() || !blob?.size) return;
      kind.value = blob.type.startsWith("video/") ? "video" : blob.type.startsWith("image/") ? "image" : "";
      if (!kind.value) return;
      transparent.value = kind.value === "image" && alpha;
      objectUrl = URL.createObjectURL(blob);
      url.value = objectUrl;
    } };
    const refresh = () => {
      if (dialog.open) {
        reset();
        emit("refresh");
      } else reset();
    };
    const changed = (event) => {
      if (url.value && event.target.matches("input,select,textarea")) {
        reset();
        emit("refresh");
      }
    };
    const hidden = () => {
      if (document.hidden) video.value?.pause();
    };
    onMounted3(() => {
      dialog = root.value.closest("dialog");
      if (!dialog) return;
      previews.set(props.id, controller);
      observer = new MutationObserver(refresh);
      observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
      dialog.addEventListener("close", reset);
      dialog.addEventListener("change", changed);
      document.addEventListener("visibilitychange", hidden);
      window.addEventListener("pagehide", reset);
      if (dialog.open) refresh();
    });
    onBeforeUnmount2(() => {
      reset();
      observer?.disconnect();
      dialog?.removeEventListener("close", reset);
      dialog?.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", reset);
      if (previews.get(props.id) === controller) previews.delete(props.id);
    });
    return { ...language, root, canvas, video, url, kind, transparent, streaming };
  },
  template: `<figure ref="root" class="export-preview" :data-transparency="(streaming||url?transparent:transparency)?'grid':undefined" :id="id" data-preview-background="dark" :aria-label="t(label)"><div v-if="$slots.default" v-show="!url&&!streaming" class="export-preview-content"><slot/></div><canvas ref="canvas" v-show="!url&&(streaming||!$slots.default)" width="1" height="1" role="img" :aria-label="t(label)"></canvas><video v-if="kind==='video'" ref="video" :src="url" controls playsinline preload="metadata" @play="$emit('play')" :aria-label="t(label)"></video><img v-else-if="kind==='image'" :src="url" :alt="t(label)"></figure>`
};
var ExportPreviewExample = { components: { ExportPreview }, props: { id: { type: String, default: "export-preview-example" } }, setup(props) {
  const language = useLocale(), dialog = ref5(null), position = ref5(0), ratio = ref5("16:9"), source = document.createElement("canvas");
  function draw() {
    if (!dialog.value?.open) return;
    resetExportPreview(props.id + "-frame");
    const [w, h2] = ratio.value.split(":").map(Number);
    source.width = 640;
    source.height = Math.round(640 * h2 / w);
    const context = source.getContext("2d");
    context.fillStyle = "#111";
    context.fillRect(0, 0, source.width, source.height);
    context.fillStyle = "#ff6b35";
    context.fillRect(Number(position.value) * (source.width - 100), source.height / 2 - 50, 100, 100);
    publishExportFrame(props.id + "-frame", source);
  }
  return { ...language, dialog, position, ratio, draw };
}, template: `<button class="button" type="button" aria-haspopup="dialog" :aria-controls="id+'-dialog'" @click="dialog.showModal()">{{t('내보내기 미리보기')}}</button><dialog ref="dialog" class="dialog" :id="id+'-dialog'" :aria-labelledby="id+'-title'"><header class="dialog-header"><h3 class="dialog-title" :id="id+'-title'">{{t('내보내기 미리보기')}}</h3></header><div class="dialog-main"><section class="field-group"><div class="field-group-main"><export-preview :id="id+'-frame'" @refresh="draw"/><div class="field" data-direction="row"><label class="field-label" :for="id+'-ratio'">{{t('화면 비율')}}</label><div class="field-main"><select class="select" :id="id+'-ratio'" v-model="ratio" @change="draw"><option>16:9</option><option>9:16</option><option>1:1</option></select></div></div><div class="field" data-direction="row"><label class="field-label" :for="id+'-position'">{{t('미리보기 위치')}}</label><div class="field-main"><input class="range" type="range" min="0" max="1" step=".01" :id="id+'-position'" v-model="position" @input="draw"></div></div></div></section></div><footer class="dialog-footer"><button class="button" type="button" @click="dialog.close()">{{t('닫기')}}</button></footer></dialog>` };

// standalone:rainbow/assets/js/field-label.js
var documents5 = /* @__PURE__ */ new WeakSet();
var generatedTitles = /* @__PURE__ */ new WeakMap();
function initFieldLabelTitles(doc = document) {
  if (documents5.has(doc)) return;
  documents5.add(doc);
  const update = (event) => {
    const label = event.target.closest?.(".field-label,.button");
    if (!label) return;
    const previous = generatedTitles.get(label);
    if (label.hasAttribute("title") && label.title !== previous) return;
    const title = (label.getAttribute("aria-label") || label.querySelector('.button-state > [data-active="true"]')?.textContent || label.textContent).trim();
    if (label.title !== title) label.title = title;
    generatedTitles.set(label, title);
  };
  doc.addEventListener("pointerover", update);
  doc.addEventListener("focusin", update);
}

// standalone:rainbow/assets/js/color-control.js
import { computed as computed3, ref as ref6 } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";
var ColorControl = {
  props: { field: Object, editor: Object, revision: Number, inputId: String, pickerLabel: String, describedby: String, showError: Boolean },
  setup(props) {
    const language = useLocale(), selectedFormat = ref6("hex");
    const resolved = computed3(() => {
      props.revision;
      return props.editor.field(props.field.id, props.editor.effective);
    });
    const format = computed3(() => resolved.value.ui?.formatSelect ? selectedFormat.value : "hex");
    const value = computed3(() => {
      props.revision;
      return props.editor.effective[props.field.id];
    });
    const error = computed3(() => {
      props.revision;
      language.locale.value;
      return props.editor.errorText(props.field.id);
    });
    const current = computed3(() => {
      props.revision;
      const draft = props.editor.drafts[props.field.id];
      return draft ? colorDraft(draft.raw, format.value) : formatColor(value.value, format.value);
    });
    const disabled = computed3(() => {
      props.revision;
      return !props.editor.enabled(props.field.id);
    });
    const id = computed3(() => props.inputId || "field-" + props.field.id);
    const describe = computed3(() => [props.describedby, format.value !== "hex" ? id.value + "-format-help" : "", props.showError && error.value ? id.value + "-error" : ""].filter(Boolean).join(" ") || void 0);
    const commit = (event) => !disabled.value && !event?.target?.matches?.(":disabled") && props.editor.commit(props.field.id);
    const input = (event) => {
      if (!event.isComposing) props.editor.input(props.field.id, colorRaw(event.target.value, format.value));
    };
    const key = (event) => {
      if (disabled.value || event.isComposing) return;
      if (event.key === "Escape") {
        if (props.editor.cancel(props.field.id)) {
          event.preventDefault();
          event.stopPropagation();
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        commit();
      }
    };
    function changeFormat(event) {
      if (props.editor.drafts[props.field.id] && !commit()) {
        event.target.value = format.value;
        return;
      }
      selectedFormat.value = event.target.value;
    }
    return { ...language, format, resolved, value, error, current, disabled, id, describe, commit, input, key, changeFormat };
  },
  template: `<div class="color-field">
    <div class="color-control">
      <input class="color-picker" type="color" :disabled="disabled || resolved.readonly" :value="value" :aria-label="pickerLabel?t(pickerLabel):t('{label} 선택',{label:t(resolved.label)})" @input="editor.input(field.id,$event.target.value)" @change="commit" @blur="commit">
      <select v-if="resolved.ui?.formatSelect" class="select color-format" :value="format" :disabled="disabled" :aria-label="t('{label} 형식',{label:t(resolved.label)})" @change="changeFormat"><option value="hex">HEX</option><option value="rgb">RGB</option><option value="hsl">HSL</option></select>
      <input class="input hex-input" :id="id" :disabled="disabled" :readonly="resolved.readonly" :value="current" :aria-invalid="error?'true':undefined" :aria-describedby="describe" spellcheck="false" autocomplete="off" @input="input" @compositionend="input" @blur="commit" @keydown="key">
    </div>
    <p v-if="format!=='hex'" class="field-description" :id="id+'-format-help'">{{t(format==='rgb'?'R, G, B · 각각 0–255':'H, S, L · 0–360, 0–100%, 0–100%')}}</p>
    <p v-if="showError && error" class="field-error" :id="id+'-error'" aria-live="polite">{{error}}</p>
  </div>`
};

// standalone:rainbow/assets/js/field-control.js
import { computed as computed4 } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";
var fieldFeedback = `    <div v-if="resolved.options?.some(o=>o.disabled && o.reason)" class="field-description" :id="'options-help-'+resolved.id"><p v-for="option in resolved.options.filter(o=>o.disabled && o.reason)" :key="option.value">{{t(option.label)}}: {{t(option.reason)}}</p></div>
    <div v-if="resolved.commitMode==='explicit'" class="group" data-direction="row" data-wrap="true">
      <button v-bind="applyAttrs" type="button" class="button" :disabled="!enabled || resolved.readonly || !pending" @click="apply">{{t(resolved.ui?.applyLabel || '적용')}}</button>
      <button v-bind="cancelAttrs" type="button" class="button" :disabled="!enabled || resolved.readonly || !pending" @click="cancel">{{t(resolved.ui?.cancelLabel || '취소')}}</button>
      <span v-if="pending" class="field-description" role="status">{{t('미적용')}}</span>
    </div>
    <p v-if="resolved.description" class="field-description" :id="'help-'+resolved.id">{{t(resolved.description)}}</p>
    <p v-if="error" class="field-error" :id="'error-'+resolved.id" aria-live="polite">{{error}}</p>`;
var FieldControl = {
  components: { ColorControl },
  props: ["field", "editor", "revision", "controlAttrs", "applyAttrs", "cancelAttrs"],
  setup(props) {
    assertFieldEditor(props.editor);
    initFieldLabelTitles();
    const language = useLocale();
    const current = computed4(() => {
      props.revision;
      return props.editor.drafts[props.field.id]?.raw ?? props.editor.project.values[props.field.id];
    });
    const value = computed4(() => {
      props.revision;
      return props.editor.effective[props.field.id];
    });
    const error = computed4(() => {
      props.revision;
      language.locale.value;
      return props.editor.errorText(props.field.id);
    });
    const visible = computed4(() => {
      props.revision;
      return props.editor.visible(props.field.id, props.editor.effective);
    });
    const resolved = computed4(() => {
      props.revision;
      return props.editor.field(props.field.id, props.editor.effective);
    });
    const enabled = computed4(() => {
      props.revision;
      return props.editor.enabled(props.field.id);
    });
    const rowCheckbox = computed4(() => resolved.value.type === "checkbox" && resolved.value.ui?.direction === "row");
    const controlId = computed4(() => props.controlAttrs?.id || "field-" + props.field.id);
    const pending2 = computed4(() => {
      props.revision;
      return !!props.editor.drafts[props.field.id];
    });
    const optionGroups = computed4(() => {
      const groups = [];
      for (const option of resolved.value.options || []) {
        const label = option.group || null, last = groups.at(-1);
        if (last?.label === label) last.options.push(option);
        else groups.push({ label, options: [option] });
      }
      return groups;
    });
    const describedby = computed4(() => [props.controlAttrs?.["aria-describedby"], resolved.value.description ? "help-" + resolved.value.id : "", error.value ? "error-" + resolved.value.id : "", resolved.value.options?.some((o) => o.disabled && o.reason) ? "options-help-" + resolved.value.id : ""].filter(Boolean).join(" ") || void 0);
    return { ...language, icon, clear(event) {
      props.editor.input(props.field.id, "", "text");
      if (resolved.value.commitMode !== "explicit") props.editor.commit(props.field.id);
      event.currentTarget.closest(".text-input").querySelector("input").focus();
    }, rowCheckbox, resolved, enabled, current, value, error, visible, describedby, controlId, pending: pending2, optionGroups, ...fieldInput(props.field, props.editor) };
  },
  template: `
  <div class="field" :data-field="resolved.id" :data-boundary="resolved.ui?.boundary" :data-size="resolved.ui?.size" :data-label-size="resolved.ui?.labelSize" :data-direction="resolved.type==='checkbox'?(rowCheckbox?'row':undefined):(resolved.ui?.direction ?? 'column')" v-show="visible">
    <label v-if="(resolved.type!=='checkbox' && resolved.type!=='radio') || rowCheckbox" class="field-label" :title="t(resolved.label)" :for="controlId">{{t(resolved.label)}}</label>
    <span v-else-if="resolved.type==='radio'" class="field-label" :title="t(resolved.label)" aria-hidden="true">{{t(resolved.label)}}</span>
    <template v-if="resolved.type==='checkbox' && !rowCheckbox">
    <label class="choice"><input :disabled="!enabled || resolved.readonly" type="checkbox" :aria-invalid="error?'true':undefined" :aria-describedby="describedby" :id="controlId" :checked="current" @change="editor.immediate(resolved.id,$event.target.checked)">{{t(resolved.label)}}</label>
    ${fieldFeedback}
    </template>
    <div v-else class="field-main">
    <input v-if="rowCheckbox" v-bind="controlAttrs" class="checkbox" :disabled="!enabled || resolved.readonly" type="checkbox" :aria-invalid="error?'true':undefined" :aria-describedby="describedby" :id="controlId" :checked="current" @change="editor.immediate(resolved.id,$event.target.checked)">
    <textarea v-bind="controlAttrs" :disabled="!enabled" :readonly="resolved.readonly" v-else-if="resolved.type==='textarea'" class="textarea" :data-resize="resolved.ui?.resize" :data-font="resolved.ui?.font" :data-height="resolved.ui?.height" :wrap="resolved.ui?.wrap" :spellcheck="resolved.ui?.spellcheck" :id="controlId" :value="current" :aria-invalid="error?'true':undefined" :aria-describedby="describedby" @input="input" @compositionend="compositionEnd" @blur="commit" @keydown="key"></textarea>
    <div v-else-if="resolved.type==='text'" class="text-input" :class="{'input-affixes':resolved.ui?.prefix || resolved.ui?.suffix || resolved.ui?.iconStart || resolved.ui?.iconEnd || resolved.ui?.clearable}">
      <span v-if="resolved.ui?.iconStart" class="input-decoration control-icon" v-html="icon(resolved.ui.iconStart)"></span>
      <span v-if="resolved.ui?.prefix" class="input-prefix" :id="'prefix-'+resolved.id" :title="t(resolved.ui.prefix)">{{t(resolved.ui.prefix)}}</span>
      <input :disabled="!enabled" :readonly="resolved.readonly" class="input" :data-font="resolved.ui?.font" :id="controlId" :value="current" :aria-invalid="error?'true':undefined" :aria-describedby="[resolved.ui?.prefix?'prefix-'+resolved.id:'',resolved.ui?.suffix?'suffix-'+resolved.id:'',describedby].filter(Boolean).join(' ') || undefined" @input="input" @compositionend="compositionEnd" @blur="commit" @keydown="key">
      <span v-if="resolved.ui?.suffix" class="input-suffix" :id="'suffix-'+resolved.id" :title="t(resolved.ui.suffix)">{{t(resolved.ui.suffix)}}</span>
      <span v-if="resolved.ui?.iconEnd" class="input-decoration control-icon" v-html="icon(resolved.ui.iconEnd)"></span>
      <button v-if="resolved.ui?.clearable" type="button" class="button input-clear" data-icon-position="only" :disabled="!enabled || resolved.readonly || !current" :aria-label="t('{label} 지우기',{label:t(resolved.label)})" @mousedown.prevent @click="clear" v-html="icon('close')"></button>
    </div>
    <div v-else-if="resolved.type==='number'" :class="{'range-control':resolved.ui?.slider}">
      <input :disabled="!enabled || resolved.readonly" v-if="resolved.ui?.slider" class="range" type="range" :min="resolved.min" :max="resolved.max" :step="resolved.step" :value="value" :aria-label="t('{label} 슬라이더',{label:t(resolved.label)})" :aria-describedby="describedby" @input="input" @change="rangeChange" @keyup="rangeKeyUp" @blur="rangeBlur" @pointercancel="cancel" @keydown="key">
      <div class="input-unit"><input :disabled="!enabled" :readonly="resolved.readonly" class="input number-input" type="text" inputmode="decimal" role="spinbutton" :aria-valuemin="resolved.min" :aria-valuemax="resolved.max" :aria-valuenow="value ?? undefined" :aria-valuetext="value===null?t('자동'):undefined" :id="controlId" :value="current" :aria-invalid="error?'true':undefined" :aria-describedby="describedby" @input="input" @compositionend="compositionEnd" @blur="commit" @keydown="key" @keyup="numberKeyUp"><span class="field-unit">{{t(resolved.unit)}}</span></div>
    </div>
    <color-control v-else-if="resolved.type==='color'" :field="resolved" :editor="editor" :revision="revision" :describedby="describedby"></color-control>
    <select v-bind="controlAttrs" :disabled="!enabled || resolved.readonly" v-else-if="resolved.type==='select'" class="select" :data-font="resolved.ui?.font" :id="controlId" :value="current" :aria-invalid="error?'true':undefined" :aria-describedby="describedby" @change="editor.immediate(resolved.id,resolved.options[$event.target.selectedIndex].value)"><template v-for="(group,index) in optionGroups" :key="index"><optgroup v-if="group.label" :label="t(group.label)"><option v-for="option in group.options" :key="option.value" :value="option.value" :disabled="option.disabled">{{t(option.label)}}</option></optgroup><template v-else><option v-for="option in group.options" :key="option.value" :value="option.value" :disabled="option.disabled">{{t(option.label)}}</option></template></template></select>
    <fieldset v-else-if="resolved.type==='radio'" class="field-control" :aria-invalid="error?'true':undefined" :aria-describedby="describedby"><legend class="visually-hidden">{{t(resolved.label)}}</legend><div class="segmented"><label v-for="option in resolved.options" :key="option.value" class="segment"><input :disabled="!enabled || resolved.readonly || option.disabled" type="radio" :name="resolved.id" :value="option.value" :checked="current===option.value" @change="editor.immediate(resolved.id,option.value)"><span v-if="option.icon" class="control-icon" v-html="icon(option.icon)"></span>{{t(option.label)}}</label></div></fieldset>

    ${fieldFeedback}
    </div>
  </div>`
};

// standalone:rainbow/assets/js/field-layout.js
import { h, normalizeClass } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";
function fieldChildren(children) {
  const hasClass = (node, name) => normalizeClass(node?.props?.class).split(/\s+/).includes(name);
  if (children.some((node) => hasClass(node, "field-main"))) return children;
  const labels = children.filter((node) => hasClass(node, "field-label"));
  if (!labels.length) return children;
  return [...labels, h("div", { class: "field-main" }, children.filter((node) => !hasClass(node, "field-label")))];
}

// standalone:rainbow/assets/js/lifetime.js
function createLifetime() {
  let disposed = false;
  const cleanups = [];
  function add(cleanup) {
    if (disposed) cleanup();
    else cleanups.push(cleanup);
    return cleanup;
  }
  function listen(target, type, handler, options) {
    if (disposed || !target) return;
    target.addEventListener(type, handler, options);
    add(() => target.removeEventListener(type, handler, options));
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.splice(0).reverse()) try {
      cleanup();
    } catch (error) {
      console.error(error);
    }
  }
  return { add, listen, dispose, get disposed() {
    return disposed;
  } };
}

// standalone:rainbow/assets/js/panel-tab.js
function createPanelTabPreference({ scope, tabs, legacy = [], storage }) {
  const allowed = new Set(tabs);
  if (!allowed.size || tabs.some((tab) => typeof tab !== "string" || !tab)) throw new TypeError("Panel tabs require stable IDs");
  const store = globalThis.RainbowStorage.create({ scope, name: "panel-tab", validate: (value) => typeof value === "string", legacy, ...storage ? { storage } : {} });
  return Object.freeze({
    key: store.key,
    read(fallback = tabs[0]) {
      const initial = allowed.has(fallback) ? fallback : tabs[0];
      try {
        const saved = store.read();
        return allowed.has(saved) ? saved : initial;
      } catch {
        return initial;
      }
    },
    write(tab) {
      if (!allowed.has(tab)) return false;
      try {
        store.write(tab);
        return true;
      } catch {
        return false;
      }
    }
  });
}

// standalone:rainbow/assets/js/work-file.js
var WorkFileError = class extends Error {
  constructor(message2) {
    super(message2);
    this.name = "WorkFileError";
  }
};
function validateWorkFile(value, { format, version = 1 }) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.format !== format) throw new WorkFileError("이 생성기에서 지원하는 작업 파일이 아닙니다.");
  if (!Number.isSafeInteger(value.version) || value.version !== version) throw new WorkFileError("지원하지 않는 작업 파일 버전입니다.");
  return value;
}
function parseWorkJSON(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new WorkFileError("올바른 JSON 작업 파일을 선택해주세요.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new WorkFileError("작업 파일의 형식을 확인해주세요.");
  return value;
}
function createWorkFile(value, { maxBytes } = {}) {
  const blob = new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
  if (maxBytes && blob.size > maxBytes) throw new WorkFileError("작업 파일 용량 제한을 넘었습니다.");
  return blob;
}
function createWorkPreparation({ signal: parent, timeoutMs = 3e4 } = {}) {
  const controller = new AbortController(), { signal } = controller, started = Date.now();
  const cancel = (reason = new DOMException("작업을 취소했습니다.", "AbortError")) => controller.abort(reason);
  const timeout = () => cancel(Object.assign(new WorkFileError("작업 파일 준비가 지연되고 있습니다. 다시 시도해주세요."), { name: "TimeoutError" }));
  const abort = () => cancel(parent.reason);
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(timeout, timeoutMs);
  const check = () => {
    if (Date.now() - started >= timeoutMs) timeout();
    signal.throwIfAborted();
  };
  function wait(promise, releaseLate = () => {
  }) {
    return new Promise((resolve, reject) => {
      const aborted = () => reject(signal.reason);
      if (signal.aborted) aborted();
      else signal.addEventListener("abort", aborted, { once: true });
      Promise.resolve(promise).then((value) => {
        signal.removeEventListener("abort", aborted);
        try {
          check();
          resolve(value);
        } catch (error) {
          try {
            releaseLate(value);
          } catch (cleanupError) {
            console.error(cleanupError);
          }
          reject(error);
        }
      }, (error) => {
        signal.removeEventListener("abort", aborted);
        reject(error);
      });
    });
  }
  const finish = () => {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
  };
  return { signal, check, wait, cancel, finish };
}
async function readWorkFile(file, { maxBytes, timeoutMs = 3e4, signal } = {}) {
  if (!file?.size) throw new WorkFileError("빈 작업 파일은 불러올 수 없습니다.");
  if (maxBytes && file.size > maxBytes) throw new WorkFileError("작업 파일 용량 제한을 넘었습니다.");
  const operation = createWorkPreparation({ signal, timeoutMs });
  try {
    operation.check();
    const value = parseWorkJSON(await operation.wait(file.text()));
    operation.check();
    return value;
  } finally {
    operation.finish();
  }
}
function workFileName(generator, kind = "project", date = /* @__PURE__ */ new Date()) {
  const name = String(generator).replace(/-generator$/, "");
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !/^[a-z][a-z0-9-]*$/.test(kind) || !(date instanceof Date) || !Number.isFinite(date.getTime())) throw new TypeError("Invalid work filename arguments");
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = String(date.getFullYear()).padStart(4, "0") + pad(date.getMonth() + 1) + pad(date.getDate()) + "-" + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
  return `${name}.${kind}.${stamp}.json`;
}

// standalone:rainbow/assets/js/presets.js
var localFile = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:[.-][a-z0-9]+)*\.json$/;
function definePresets(entries) {
  const seen = /* @__PURE__ */ new Set();
  if (!Array.isArray(entries)) throw new TypeError("Invalid preset catalog");
  return Object.freeze(entries.map((entry) => {
    if (!entry || typeof entry.file !== "string" || !localFile.test(entry.file) || seen.has(entry.file) || !["ko", "en"].every((locale2) => typeof entry.name?.[locale2] === "string" && entry.name[locale2].trim())) throw new TypeError("Invalid preset entry");
    seen.add(entry.file);
    return Object.freeze({ ...entry, name: Object.freeze({ ...entry.name }) });
  }));
}
async function readPresetFile(file, { baseURL, maxBytes, timeoutMs = 3e4, signal, fetchResource = globalThis.fetch } = {}) {
  if (typeof file !== "string" || !localFile.test(file) || !Number.isFinite(maxBytes) || maxBytes <= 0) throw new WorkFileError("프리셋을 불러오지 못했습니다. 다시 시도해 주세요.");
  const base = new URL(baseURL), url = new URL(file, base);
  if (!base.pathname.endsWith("/") || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new WorkFileError("프리셋을 불러오지 못했습니다. 다시 시도해 주세요.");
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchResource(url.href, { signal: controller.signal, redirect: "error", cache: "no-cache" });
    if (!response.ok) throw new WorkFileError("프리셋을 불러오지 못했습니다. 다시 시도해 주세요.");
    if (Number(response.headers.get("content-length") || 0) > maxBytes) throw new WorkFileError("작업 파일 용량 제한을 넘었습니다.");
    return await readWorkFile(await response.blob(), { maxBytes, timeoutMs, signal: controller.signal });
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (controller.signal.aborted) throw new WorkFileError("프리셋을 불러오지 못했습니다. 다시 시도해 주세요.");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
function createPresetSelection(equal2 = (a, b) => a === b) {
  const applied = [];
  return {
    get size() {
      return applied.length;
    },
    remember(id, snapshot) {
      const previous = applied.findIndex(([, expected]) => equal2(snapshot, expected));
      if (previous >= 0) applied.splice(previous, 1);
      applied.push([id, snapshot]);
      if (applied.length > 51) applied.shift();
    },
    match(snapshot) {
      return [...applied].reverse().find(([, expected]) => equal2(snapshot, expected))?.[0] || "";
    }
  };
}

// standalone:rainbow/assets/js/preview-transport.js
import { computed as computed5 } from "../vendor/vue.esm-browser.prod.js?v=1791459556417";

// standalone:rainbow/assets/js/time-format.js
function formatTime(value) {
  const seconds = Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
  return [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

// standalone:rainbow/assets/js/preview-transport.js
var PreviewTransport = {
  components: { PlaybackButton },
  props: { id: { type: String, required: true }, mode: { type: String, default: "timeline" }, playing: Boolean, pending: Boolean, showStop: Boolean, value: { type: Number, default: 0 }, duration: { type: Number, default: 0 }, step: { type: Number, default: 0.1 }, disabled: Boolean, showTime: { type: Boolean, default: true }, label: String, playLabel: String, buttonAttrs: Object, rangeAttrs: Object, timeAttrs: Object },
  emits: ["toggle", "stop", "seek", "seek-end"],
  setup(props, { emit }) {
    const elapsed = computed5(() => props.mode === "elapsed");
    const duration = computed5(() => Number.isFinite(props.duration) ? Math.max(0, props.duration) : 0);
    const position = computed5(() => Math.max(0, Math.min(elapsed.value ? Infinity : duration.value, Number.isFinite(props.value) ? props.value : 0)));
    const locked = computed5(() => props.disabled || props.pending || !elapsed.value && duration.value === 0);
    const time = computed5(() => elapsed.value ? formatTime(position.value) : `${formatTime(position.value)} / ${formatTime(duration.value)}`);
    function seek(event, type) {
      if (locked.value || elapsed.value) return;
      const value = Number(event.target.value);
      if (Number.isFinite(value)) emit(type, Math.max(0, Math.min(duration.value, value)));
    }
    return { ...useLocale(), icon, elapsed, duration, position, locked, time, toggle() {
      if (!locked.value) emit("toggle");
    }, stop() {
      if (!props.disabled) emit("stop");
    }, seek: (event) => seek(event, "seek"), finish: (event) => seek(event, "seek-end") };
  },
  template: `<div class="playback-control" :data-mode="mode" :data-pending="pending || undefined">
  <playback-button :aria-busy="pending || undefined" v-bind="buttonAttrs" :playing="playing" :disabled="locked" :label="pending?t('처리 중'):playLabel" @toggle="toggle"></playback-button>
  <button v-if="showStop" class="button" data-icon-position="only" type="button" :disabled="disabled" :aria-label="t('정지')" :title="t('정지')" @click="stop" v-html="icon('stop')"></button>
  <slot name="actions" :disabled="locked"></slot>
  <input v-if="!elapsed" v-bind="rangeAttrs" :id="rangeAttrs?.id || id+'-position'" class="range" type="range" min="0" :max="duration" :step="step>0?step:.1" :value="position" :disabled="locked" :aria-label="label || t('재생 위치')" :aria-valuetext="time" @input="seek" @change="finish">
  <span v-if="showTime" v-bind="timeAttrs" class="time-value" :aria-label="t('재생 시간')">{{time}}</span>
  <span class="visually-hidden" role="status">{{pending?t('처리 중'):''}}</span>
 </div>`
};

// standalone:rainbow/assets/js/recovery-assets.js
var preparedFiles = /* @__PURE__ */ new WeakMap();
async function packRecoveryFile(file) {
  if (file === null) return null;
  if (!(file instanceof Blob)) throw new TypeError("Invalid recovery file");
  if (!preparedFiles.has(file)) {
    const prepared = file.arrayBuffer().then((bytes) => ({ bytes, type: file.type, ...file instanceof File ? { name: file.name, lastModified: file.lastModified } : {} }));
    preparedFiles.set(file, prepared);
    prepared.catch(() => preparedFiles.delete(file));
  }
  return preparedFiles.get(file);
}
function unpackRecoveryFile(record) {
  if (record === null) return null;
  if (record instanceof Blob) return record;
  if (!(record?.bytes instanceof ArrayBuffer) || typeof record.type !== "string") throw new TypeError("Invalid recovery file");
  if (record.name !== void 0) {
    if (typeof record.name !== "string" || !Number.isFinite(record.lastModified)) throw new TypeError("Invalid recovery filename");
    return new File([record.bytes], record.name, { type: record.type, lastModified: record.lastModified });
  }
  return new Blob([record.bytes], { type: record.type });
}

// standalone:rainbow/assets/js/storage-names.js
var DATABASE_NAMES = Object.freeze({
  recovery: "shared:recovery",
  workspaces: "shared:workspaces",
  motionFonts: "motion-typography-generator:fonts"
});
var LEGACY_DATABASE_NAMES = Object.freeze({
  recovery: "rds-generator-recovery",
  workspaces: "generator-workspaces",
  motionFonts: "motion-typography-fonts",
  mockupAssets: "mockup-generator-assets-2.0.0"
});

// standalone:rainbow/assets/js/recovery-store.js
var RECOVERY_WARNING = "자동 저장을 사용할 수 없습니다. 작업 파일로 저장해주세요.";
var isRetryableRecoveryError = (error) => ["quota", "unavailable", "aborted", "blocked"].includes(error?.code);
var retentionRequested = false;
var RECOVERY_DATABASE = DATABASE_NAMES.recovery;
function snapshotData(value, seen = /* @__PURE__ */ new Map()) {
  if (typeof Blob !== "undefined" && value instanceof Blob) return value;
  if (value && typeof value === "object" && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    if (seen.has(value)) return seen.get(value);
    const copy = Array.isArray(value) ? [] : {};
    seen.set(value, copy);
    for (const key of Object.keys(value)) Object.defineProperty(copy, key, { value: snapshotData(value[key], seen), enumerable: true, writable: true, configurable: true });
    return copy;
  }
  return structuredClone(value);
}
function createRecoveryStore({ scope, name = "session", schemaVersion = 1, validate = () => true, legacy, encode = async (data) => data, decode = async (data) => data, indexedDB = globalThis.indexedDB, locks = globalThis.navigator?.locks, databaseName = RECOVERY_DATABASE } = {}) {
  if (!/^[a-z0-9-]+$/.test(scope) || !/^[a-z0-9-]+$/.test(name) || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) throw new TypeError("Invalid recovery scope");
  const key = `rainbow:${scope}:${name}`;
  const previousKey = `rds:${scope}:${name}`;
  let revision, previousRevision, protectedData = false, queue = Promise.resolve();
  const check = (data) => {
    try {
      if (data === void 0 || !validate(data)) throw new DatabaseError("invalid-data");
      return data;
    } catch (error) {
      throw error instanceof DatabaseError ? error : new DatabaseError("invalid-data", error);
    }
  };
  const open = () => openBrowserDatabase({ name: databaseName, indexedDB, upgrade: (db) => {
    if (!db.objectStoreNames.contains("work")) db.createObjectStore("work");
  } });
  function verify(record) {
    if (!record || !["rainbow-browser-work", "rds-browser-work"].includes(record.format) || record.scope !== scope || record.name !== name || !Number.isSafeInteger(record.revision) || record.revision < 1) throw new DatabaseError("invalid-record");
    if (record.version !== 1 || record.schemaVersion !== schemaVersion) throw new DatabaseError("unsupported-version");
  }
  async function read() {
    try {
      const db = await open();
      let record;
      try {
        const tx = db.transaction("work", "readonly"), done = transactionDone(tx), store = tx.objectStore("work"), request = store.get(key);
        request.onsuccess = () => {
          record = request.result;
        };
        await done;
        if (record === void 0) {
          const oldTx = db.transaction("work", "readonly"), oldDone = transactionDone(oldTx), oldRequest = oldTx.objectStore("work").get(previousKey);
          let previous;
          oldRequest.onsuccess = () => {
            previous = oldRequest.result;
          };
          await oldDone;
          if (previous !== void 0) {
            verify(previous);
            const value2 = check(await decode(previous.data));
            revision = 0;
            previousRevision = previous.revision;
            return value2;
          }
        }
      } finally {
        db.close();
      }
      if (record === void 0) {
        if (databaseName === RECOVERY_DATABASE) {
          const previousDB = await openExistingBrowserDatabase({ name: LEGACY_DATABASE_NAMES.recovery, indexedDB });
          if (previousDB) try {
            const tx = previousDB.transaction("work", "readonly"), done = transactionDone(tx), request = tx.objectStore("work").get(previousKey);
            request.onsuccess = () => {
              record = request.result;
            };
            await done;
          } finally {
            previousDB.close();
          }
          if (record !== void 0) {
            verify(record);
            const value2 = check(await decode(record.data));
            revision = 0;
            return value2;
          }
        }
        const previous = legacy?.read() ?? null;
        revision = 0;
        return previous === null ? null : check(await decode(snapshotData(previous)));
      }
      verify(record);
      const value = check(await decode(record.data));
      revision = record.revision;
      return value;
    } catch (error) {
      protectedData = true;
      throw databaseError(error);
    }
  }
  function write(value) {
    let snapshot;
    try {
      snapshot = snapshotData(check(value));
    } catch (error) {
      return Promise.reject(databaseError(error));
    }
    const operation = async () => {
      if (protectedData) throw new DatabaseError("protected");
      if (revision === void 0) await read();
      if (protectedData) throw new DatabaseError("protected");
      const data = await encode(snapshot);
      const commit = async () => {
        const db = await open();
        let conflict, committed;
        try {
          const tx = db.transaction("work", "readwrite"), done = transactionDone(tx), store = tx.objectStore("work"), request = store.get(key);
          request.onsuccess = () => {
            try {
              const current = request.result;
              if (current !== void 0) verify(current);
              if ((current?.revision ?? 0) !== revision) throw new DatabaseError("conflict");
              const put = () => {
                committed = revision + 1;
                store.put({ format: "rainbow-browser-work", version: 1, scope, name, schemaVersion, revision: committed, data }, key);
              };
              if (current === void 0 && previousRevision !== void 0) {
                const previous = store.get(previousKey);
                previous.onsuccess = () => {
                  try {
                    verify(previous.result);
                    if (previous.result.revision !== previousRevision) throw new DatabaseError("conflict");
                    put();
                  } catch (error) {
                    conflict = error;
                    tx.abort();
                  }
                };
              } else put();
            } catch (error) {
              conflict = error;
              tx.abort();
            }
          };
          try {
            await done;
          } catch (error) {
            throw conflict || error;
          }
          revision = committed;
        } finally {
          db.close();
        }
      };
      if (locks?.request) await locks.request(key, commit);
      else await commit();
      if (!retentionRequested) {
        retentionRequested = true;
        void retainBrowserStorage();
      }
      return snapshot;
    };
    const result = queue.then(operation).catch((error) => {
      const failure = databaseError(error);
      if (!isRetryableRecoveryError(failure)) protectedData = true;
      throw failure;
    });
    queue = result.catch(() => {
    });
    return result;
  }
  return Object.freeze({ key, read, write, protect: () => {
    protectedData = true;
  }, settled: () => queue });
}

// standalone:rainbow/assets/js/startup.js
var STARTUP_MIN_MS = 1e3;
var STARTUP_DELAY_MS = 5e3;
function waitForStartup(promise, signal) {
  if (!signal) return Promise.resolve(promise);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then((value) => {
      signal.removeEventListener("abort", abort);
      if (!signal.aborted) resolve(value);
    }, (error) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
  });
}
function showStartupDelay(rootDocument = document) {
  let overlay = rootDocument.querySelector('body > .startup[data-presentation="quote"]');
  if (overlay) {
    overlay.dataset.startupDelayed = "";
    return;
  }
  if (!overlay) {
    overlay = rootDocument.createElement("p");
    overlay.className = "startup";
    overlay.dataset.presentation = "quote";
    overlay.setAttribute("role", "status");
    rootDocument.body.append(overlay);
  }
  overlay.dataset.startupDelayed = "";
  overlay.textContent = t("생성기를 계속 준비하고 있습니다. 잠시 기다려주세요.");
}
async function finishStartup(rootDocument = document) {
  const overlay = rootDocument.querySelector('body > .startup[data-presentation="quote"]');
  if (overlay) {
    const clock = rootDocument.defaultView.performance;
    const started = clock.getEntriesByName("rainbow-startup").at(-1)?.startTime ?? clock.now();
    const remaining = Math.max(0, STARTUP_MIN_MS - (clock.now() - started));
    if (remaining > 0) await new Promise((resolve) => rootDocument.defaultView.setTimeout(resolve, remaining));
    overlay.remove();
  }
  for (const root of rootDocument.querySelectorAll("[data-startup-root]")) {
    root.removeAttribute("inert");
    root.removeAttribute("aria-busy");
    root.removeAttribute("data-startup-root");
  }
}
async function runStartup(start, { dispose = () => {
}, report, root = document.body } = {}) {
  const view = root.ownerDocument.defaultView, clock = view.performance;
  view.dispatchEvent(new view.Event("rainbow-startup-managed"));
  if (!clock.getEntriesByName("rainbow-startup").length) clock.mark("rainbow-startup");
  const started = clock.getEntriesByName("rainbow-startup").at(-1).startTime;
  const controller = new AbortController(), { signal } = controller;
  const check = () => signal.throwIfAborted();
  const timer = view.setTimeout(() => showStartupDelay(root.ownerDocument), Math.max(0, STARTUP_DELAY_MS - (clock.now() - started)));
  try {
    check();
    await waitForStartup(start({ signal, check }), signal);
    check();
    return true;
  } catch (error) {
    controller.abort(error);
    try {
      await dispose();
    } catch (cleanupError) {
      console.error(cleanupError);
    }
    console.error(error);
    if (report) report(error);
    else {
      const notice = root.ownerDocument.createElement("p");
      notice.className = "startup";
      notice.dataset.presentation = "error";
      notice.setAttribute("role", "alert");
      notice.textContent = t("생성기를 준비하지 못했습니다. 새로 고침해주세요.");
      root.append(notice);
    }
    return false;
  } finally {
    view.clearTimeout(timer);
    await finishStartup(root.ownerDocument);
  }
}

// standalone:rainbow/assets/js/tool-shortcuts.js
function toolCommand(event) {
  const target = event.target, key = event.key?.toLowerCase(), mod = event.metaKey || event.ctrlKey;
  if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || target?.ownerDocument?.querySelector("dialog[open]") || target?.closest?.('[data-pattern],[data-shortcuts="local"]')) return null;
  const history = historyDirection(event);
  if (history && !(key === "y" && (event.metaKey || event.shiftKey))) return history;
  if (mod && !event.shiftKey && key === "s") return "save";
  if (mod && !event.shiftKey && key === "o") return "open";
  if (target?.closest?.('input,textarea,select,[contenteditable],[role="slider"],[role="combobox"],[role="textbox"]')) return null;
  if (mod && !event.shiftKey && key === "enter") return "export";
  if (mod && !event.shiftKey && key === ",") return "settings";
  if (!mod && !event.shiftKey && (event.code === "Space" || key === " ") && !target?.closest?.('button,a,summary,[role="button"],[role="tab"],[role="menuitem"]')) return "play";
  return null;
}
function bindToolShortcuts(lifetime, { actions, blocked = () => false, target = document }) {
  lifetime.listen(target, "keydown", (event) => {
    const command = toolCommand(event), action = actions[command];
    if (typeof action !== "function") return;
    event.preventDefault();
    if (!blocked()) action();
  });
}
export {
  initDropdowns,
  initFieldGroups,
  focusControl as r0_0,
  focusInvalid as r0_1,
  prepareAction as r0_2,
  Editor as r10_0,
  clone as r10_1,
  parse as r10_2,
  ExportPreview as r11_0,
  ExportPreviewExample as r11_1,
  isExportPreviewOpen as r11_2,
  publishExportFrame as r11_3,
  resetExportPreview as r11_4,
  setExportPreviewResult as r11_5,
  FieldControl as r12_0,
  initFieldGroups as r13_0,
  revealFieldFocus as r13_1,
  fieldChildren as r14_0,
  ValidationError as r15_0,
  changeLanguage as r15_1,
  numberLabel as r15_10,
  onLocale as r15_11,
  setLocale as r15_12,
  supportedLocales as r15_13,
  t as r15_14,
  chooseLocale as r15_2,
  countLabel as r15_3,
  createTranslator as r15_4,
  errorMessage as r15_5,
  formatIssue as r15_6,
  getLocale as r15_7,
  literal as r15_8,
  message as r15_9,
  icon as r16_0,
  iconNames as r16_1,
  createLifetime as r17_0,
  LanguageControl as r18_0,
  translateStatic as r18_1,
  useLocale as r18_2,
  createPanelTabPreference as r19_0,
  aspectRatios as r1_0,
  createPresetSelection as r20_0,
  definePresets as r20_1,
  readPresetFile as r20_2,
  PreviewTransport as r21_0,
  packRecoveryFile as r22_0,
  unpackRecoveryFile as r22_1,
  RECOVERY_DATABASE as r23_0,
  RECOVERY_WARNING as r23_1,
  createRecoveryStore as r23_2,
  isRetryableRecoveryError as r23_3,
  STARTUP_DELAY_MS as r24_0,
  STARTUP_MIN_MS as r24_1,
  finishStartup as r24_2,
  runStartup as r24_3,
  showStartupDelay as r24_4,
  waitForStartup as r24_5,
  DATABASE_NAMES as r25_0,
  LEGACY_DATABASE_NAMES as r25_1,
  formatTime as r26_0,
  bindToolShortcuts as r27_0,
  toolCommand as r27_1,
  en as r28_0,
  DEFAULT_UPLOAD_MAX_BYTES as r29_0,
  uploadLimitLabel as r29_1,
  uploadSizeError as r29_2,
  DatabaseError as r2_0,
  databaseError as r2_1,
  openBrowserDatabase as r2_2,
  openExistingBrowserDatabase as r2_3,
  retainBrowserStorage as r2_4,
  storageCapacity as r2_5,
  transactionDone as r2_6,
  WorkFileError as r30_0,
  createWorkFile as r30_1,
  createWorkPreparation as r30_2,
  parseWorkJSON as r30_3,
  readWorkFile as r30_4,
  validateWorkFile as r30_5,
  workFileName as r30_6,
  ControlOptions as r4_0,
  LabelSizeControl as r4_1,
  PlaybackButton as r4_2,
  PreviewBackgroundControl as r4_3,
  UploadCard as r4_4,
  initDialogs as r5_0,
  showAlert as r5_1,
  showConfirm as r5_2,
  download as r6_0,
  downloadName as r6_1,
  exportFilename as r6_2,
  initDropdowns as r7_0,
  assertFieldEditor as r8_0,
  historyDirection as r8_1,
  preserveHistoryDraft as r8_2,
  HoldCompare as r9_0,
  ItemList as r9_1,
  NumberGroup as r9_2,
  ValueOverride as r9_3
};
