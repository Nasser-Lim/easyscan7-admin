import { h } from "./ui.js?v=99b07e8";

export function validBox(box) {
  return Array.isArray(box) && box.length === 4 && box.every(n => Number.isFinite(n) && n >= 0 && n <= 1000)
    && box[2] > box[0] && box[3] > box[1];
}

// Legacy imports can have a verified source box without aiAmount/printedTotal.
// Its page/document binding is required before treating that saved value as the original reading.
export function sourceAmount(entry) {
  const saved = entry.amountMark;
  const bound = saved && Number.isFinite(saved.value) && validBox(saved.box) &&
    (entry.uploadIds || []).includes(saved.uploadId) &&
    (entry.sources || []).some(s => s.uploadId === saved.uploadId && s.page === saved.page &&
      (s.doc ?? 0) === (saved.doc ?? 0));
  if (bound && saved.role === "reading-difference" && saved.method === "gemini-deep-review" &&
      saved.registeredValue === entry.amount && (saved.originalAiValue ?? null) === (entry.aiAmount ?? null)) return saved.value;
  const value = entry.aiAmount ?? entry.handwrittenTotal ?? entry.printedTotal;
  if (Number.isFinite(value)) return value;
  if (bound) return saved.value;
  return !entry.amountEdit && Number.isFinite(entry.amount) ? entry.amount : null;
}

// 문자 PDF는 독립된 금액 토큰이 정확히 한 번 등장할 때만 원문 위치를 사용한다.
export function textAmount(items, viewport, value) {
  const hits = items.filter(item => {
    const token = item.str?.trim().match(/^(?:USD|CNY|JPY|KRW|[$¥￥₩])?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)$/);
    return token && Number(token[1].replaceAll(",", "")) === value;
  });
  if (hits.length > 1) return {ambiguous:true};
  if (!hits.length) return {};
  const {transform:[a,b,,,x,y],width,height} = hits[0];
  if (a <= 0 || b || !width || !height) return {};
  const [x1,y1,x2,y2] = viewport.convertToViewportRectangle([x,y-height*.2,x+width,y+height*.9]);
  const box = [Math.min(y1,y2)/viewport.height,Math.min(x1,x2)/viewport.width,
    Math.max(y1,y2)/viewport.height,Math.max(x1,x2)/viewport.width].map(n=>n*1000);
  return validBox(box) ? {box} : {};
}

// 원본 바이트는 그대로 두고 표시용 캔버스에만 위치를 그린다.
export function displayBox(box, width, height, amount) {
  const [top,left,bottom,right] = box.map((n,i)=>n*(i%2 ? width : height)/1000);
  const h = bottom-top;
  // 오른쪽 정렬된 소수 금액에서 모델이 끝 몇 자리만 감싼 경우 앞자리 여백을 복구한다.
  const digits = String(Math.abs(amount)).replace(".", "").length;
  const span = right-left;
  const extra = Number.isFinite(amount) && !Number.isInteger(amount) && span > h && span < h*digits*.59
    ? Math.min(2*h,h*digits-span) : 0;
  return [top,Math.max(0,left-extra),bottom,right];
}

export function outline(canvas, box, amount) {
  if (!validBox(box)) return;
  const ctx = canvas.getContext("2d");
  const [top,left,bottom,right] = displayBox(box, canvas.width, canvas.height, amount);
  const stroke = Math.max(1.5,Math.min(canvas.width/245,(bottom-top)*.17));
  const pad = Math.max(stroke*1.25,(bottom-top)*.13);
  const x = Math.max(stroke,left-pad), y = Math.max(stroke,top-pad);
  ctx.save();
  for (const [color, thickness] of [["#ffffffdf",stroke*1.7],["#e00021",stroke]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.strokeRect(x,y,Math.min(canvas.width-stroke,right+pad)-x,Math.min(canvas.height-stroke,bottom+pad)-y);
  }
  ctx.restore();
}

// 원본 영역만 이동한다. 영수증 끝에 찍힌 금액도 중앙에 올 수 있도록 부족한 여백을 보충한다.
export function centerAmount(image, box) {
  if (!validBox(box) || !image.isConnected) return;
  const frame = image.closest(".viewer-photo,.pdf-preview,.pdf-full-frame,.receipt-photo-frame");
  const viewport = frame?.parentElement;
  if (!viewport || !image.clientHeight || !viewport.clientHeight) return;
  const half = viewport.clientHeight / 2;
  const mid = image.clientHeight * (box[0] + box[2]) / 2000;
  frame.style.paddingTop = Math.max(12, half - mid) + "px";
  frame.style.paddingBottom = Math.max(12, half - (image.clientHeight - mid)) + "px";
  const rect = image.getBoundingClientRect();
  const bounds = viewport.getBoundingClientRect();
  viewport.scrollTop += rect.top + mid - bounds.top - viewport.clientTop - half;
  viewport.scrollLeft += rect.left + rect.width * (box[1] + box[3]) / 2000
    - bounds.left - viewport.clientLeft - viewport.clientWidth / 2;
}

export function markPhoto(img, result, amount) {
  const border = h("span", {class:"amount-outline", "aria-hidden":"true", hidden:true});
  img.after(border);
  let box, centered = false, disposed = false;
  function position() {
    if (disposed || !box || !img.naturalWidth || !img.clientWidth) return;
    if (!centered) {
      img.closest(".viewer-photo")?.classList.add("has-mark");
      centerAmount(img, box);
      centered = true;
    }
    const scale = Math.min(img.clientWidth/img.naturalWidth,img.clientHeight/img.naturalHeight);
    const w = scale*img.naturalWidth, h = scale*img.naturalHeight;
    const [t,l,b,r] = displayBox(box,w,h,amount);
    Object.assign(border.style,{
      top:(img.offsetTop+(img.clientHeight-h)/2+t-4)+"px",
      left:(img.offsetLeft+(img.clientWidth-w)/2+l-4)+"px",
      width:(r-l+8)+"px",height:(b-t+8)+"px",
    });
    border.hidden = false;
  }
  const observer = new ResizeObserver(position);
  observer.observe(img);
  observer.observe(img.parentElement);
  result.then(value => { box=value; position(); });
  return () => { disposed = true; observer.disconnect(); };
}
