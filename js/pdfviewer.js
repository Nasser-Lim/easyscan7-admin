import { h, icon, spinner } from "./ui.js?v=6b95693";
import { centerAmount, outline, textAmount } from "./amountmark.js?v=6b95693";

// PDF.js는 같은 사이트의 정적 파일로만 로드한다. 원본과 렌더링은 브라우저 안에서 처리한다.
let engine;
async function pdfEngine() {
  engine ||= import('../assets/pdfjs/pdf.js').then(pdf => {
    pdf.GlobalWorkerOptions.workerSrc = new URL('../assets/pdfjs/pdf.worker.js', import.meta.url).href;
    return pdf;
  });
  return engine;
}

export function pdfPreview(blob, url, filename, firstPage = 1, marker = null) {
  let task, document, disposed = false;
  let marking = Promise.resolve(null);
  let markedImage, markedBox;
  const center = () => { if (markedImage) centerAmount(markedImage, markedBox); };
  const canvas = h('canvas', {class:'pdf-thumb', 'aria-hidden':'true'});
  const caption = h('span', {class:'pdf-preview-label'}, h('strong', {}, '원본 PDF'),
    h('small', {}, `${firstPage}쪽 · 눌러서 확대`));
  const button = h('button', {class:'pdf-preview', type:'button', 'aria-haspopup':'dialog',
    'aria-label':`원본 PDF 전체 화면 · ${filename}`, onclick:open},
    h('span', {class:'pdf-thumb-frame'}, icon('pdf'), canvas), caption, icon('expand'));
  const ready = (async () => {
    const pdf = await pdfEngine();
    if (disposed) return;
    task = pdf.getDocument({data:new Uint8Array(await blob.arrayBuffer()), isEvalSupported:false,
      wasmUrl:new URL('../assets/pdfjs/wasm/',import.meta.url).href, cMapUrl:new URL('../assets/pdfjs/cmaps/',import.meta.url).href, cMapPacked:true,
      standardFontDataUrl:new URL('../assets/pdfjs/standard_fonts/',import.meta.url).href});
    document = await task.promise;
    if (disposed) return;
    const page = await document.getPage(Math.min(firstPage, document.numPages));
    const bounds = page.getViewport({scale:1});
    if (marker && firstPage === page.pageNumber) {
      marking = marker.lookup(async () => textAmount((await page.getTextContent()).items,bounds,marker.amount));
    }
    const viewport = page.getViewport({scale:Math.min(110 / bounds.width, 130 / bounds.height)});
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    button.classList.add('pdf-ready');
    marking.then(async box => {
      if (!box || disposed) return;
      outline(canvas,box,marker.direct ? marker.amount : null);
      const image = h('canvas', {class:'pdf-marked-page', 'aria-label':'판독 금액 위치'});
      const view = page.getViewport({scale:Math.min(1600/bounds.width,5000/bounds.height,
        Math.sqrt(5000000/(bounds.width*bounds.height)))});
      image.width = Math.ceil(view.width); image.height = Math.ceil(view.height);
      await page.render({canvasContext:image.getContext('2d'),viewport:view}).promise;
      if (disposed) return;
      outline(image,box,marker.direct ? marker.amount : null);
      button.append(image);
      button.classList.add('has-mark');
      markedImage = image;
      markedBox = box;
      center();
    }).catch(() => {}); // 렌더링 실패 시 기본 원본 뷰어 유지
  })();
  // 열기 전 오류도 처리해 콘솔에 미처리 Promise를 남기지 않는다.
  ready.catch(() => caption.querySelector('small').textContent = '눌러서 원본 확인');

  async function open() {
    let pageNumber = firstPage, scale = 1, ticket = 0, rendering;
    const body = h('div', {class:'pdf-full-body', role:'region', 'aria-label':'PDF 페이지'});
    const status = h('span', {class:'pdf-page-status', 'aria-live':'polite'});
    const previous = h('button', {class:'icon-btn', 'aria-label':'이전 페이지', onclick:() => show(pageNumber - 1)}, icon('chevron'));
    const next = h('button', {class:'icon-btn', 'aria-label':'다음 페이지', onclick:() => show(pageNumber + 1)}, icon('chevron'));
    const pages = h('select', {class:'pdf-page-select', 'aria-label':'PDF 페이지 선택', onchange:() => show(Number(pages.value))});
    const zoom = h('button', {class:'receipt-photo-fit', onclick:() => {scale = 1; show(pageNumber);}}, '전체 맞춤');
    const changeZoom = value => {scale = Math.max(1, Math.min(4, value)); show(pageNumber);};
    const close = h('button', {class:'icon-btn receipt-photo-close', autofocus:true, 'aria-label':'원본 보기 닫기', onclick:() => dialog.close()}, icon('x'));
    const download = h('a', {href:url, download:filename, class:'btn btn-ghost btn-sm'}, icon('file'), 'PDF');
    const dialog = h('dialog', {class:'receipt-photo-dialog pdf-full-dialog', 'aria-label':'원본 PDF 전체 화면'},
      h('header', {class:'receipt-photo-head'}, h('div', {}, h('h2', {}, '원본 PDF'), h('p', {}, filename)), download, close), body,
      h('footer', {class:'receipt-photo-tools'},
        h('div', {class:'pdf-page-tools'}, previous, pages, next, status),
        h('div', {class:'receipt-photo-zoom'},
          h('button', {class:'icon-btn', 'aria-label':'축소', onclick:() => changeZoom(scale / 1.5)}, icon('minus')), zoom,
          h('button', {class:'icon-btn', 'aria-label':'확대', onclick:() => changeZoom(scale * 1.5)}, icon('plus')))));
    dialog.addEventListener('close', () => {ticket++;rendering?.cancel();dialog.remove();button.focus({preventScroll:true});}, {once:true});
    button.closest('.viewer').append(dialog);
    dialog.showModal();
    body.append(spinner());
    try {
      await ready;
      if (!document) throw Error('PDF를 열 수 없습니다');
      if (!dialog.open) return;
      for (let i = 1; i <= document.numPages; i++) pages.append(h('option', {value:i}, `${i}쪽`));
      await show(Math.min(firstPage, document.numPages));
    } catch {
      if (dialog.open) body.replaceChildren(h('div', {class:'pdf-load-error'}, icon('alert'),
        '미리보기를 표시할 수 없습니다. 상단 PDF 버튼으로 원본을 내려받아 주세요.'));
    }

    async function show(number) {
      if (!document || !dialog.open) return;
      const mine = ++ticket;
      rendering?.cancel();
      pageNumber = Math.min(document.numPages, Math.max(1, number));
      previous.disabled = pageNumber === 1; next.disabled = pageNumber === document.numPages;
      pages.value = String(pageNumber); status.textContent = `/ ${document.numPages}쪽`;
      zoom.textContent = scale === 1 ? '전체 맞춤' : `${Math.round(scale*100)}% · 맞춤`;
      try {
        const page = await document.getPage(pageNumber);
        if (mine !== ticket || !dialog.open) return;
        const bounds = page.getViewport({scale:1});
        const fit = Math.min((body.clientWidth-24)/bounds.width,(body.clientHeight-24)/bounds.height);
        if (mine === 1 && marker && (marker.direct || markedBox)) {
          scale = Math.min(4, (body.clientWidth-24)/bounds.width/fit);
          if (scale > 1) zoom.textContent = "너비 맞춤";
        }
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const pixels = Math.min(fit*scale*ratio, Math.sqrt(8_000_000/(bounds.width*bounds.height)), 12000/Math.max(bounds.width,bounds.height));
        const viewport = page.getViewport({scale:pixels});
        const image = h('canvas', {'aria-label':`${pageNumber}쪽`, role:'img'});
        image.width = Math.ceil(viewport.width); image.height = Math.ceil(viewport.height);
        image.style.width = `${bounds.width*fit*scale}px`;
        image.style.height = `${bounds.height*fit*scale}px`;
        const frame = h('div', {class:'pdf-full-frame'}, image);
        body.replaceChildren(frame); body.scrollTo(0,0);
        rendering = page.render({canvasContext:image.getContext('2d'),viewport});
        await rendering.promise;
        if (number === firstPage) {
          const box = await marking;
          if (mine === ticket && dialog.open && box) {
            outline(image,box,marker?.direct ? marker.amount : null);
            if (mine === 1 || scale > 1) centerAmount(image,box);
          }
        }
      } catch(error) {
        if (mine === ticket && error.name !== 'RenderingCancelledException' && dialog.open)
          body.replaceChildren(h('p', {class:'pdf-load-error'}, '이 페이지를 표시할 수 없습니다. PDF 원본을 확인해 주세요.'));
      }
    }
  }
  return {button, center, destroy:() => {disposed=true;task?.destroy();}};
}
