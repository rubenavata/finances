// Mode privat: l'ull difumina tots els imports per poder ensenyar l'app. Es recorda entre visites.
(() => {
  const KEY = 'avata-finances:privat';
  const IMPORT = /\d[^€\d]{0,4}€|€\s?\d/;
  const marca = node => {
    if (node.nodeType === 3) { if (IMPORT.test(node.data)) node.parentElement?.classList.add('imp'); return; }
    if (node.nodeType !== 1) return;
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) marca(w.currentNode);
  };
  new MutationObserver(ms => ms.forEach(m => (m.type === 'characterData' ? marca(m.target) : m.addedNodes.forEach(marca))))
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  const boto = document.querySelector('[data-ull]');
  const posa = privat => {
    document.body.classList.toggle('privat', privat);
    boto.setAttribute('aria-pressed', privat);
    boto.title = privat ? 'Mostrar els imports' : 'Amagar els imports';
    try { localStorage.setItem(KEY, privat ? '1' : ''); } catch { /* només aquesta visita */ }
  };
  let inicial = false;
  try { inicial = localStorage.getItem(KEY) === '1'; } catch { /* res */ }
  posa(inicial);
  boto.addEventListener('click', () => posa(!document.body.classList.contains('privat')));
})();
