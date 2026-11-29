(function () {
  const marker = /^\s*[・•●▪◦]\s*(?=[^・•●▪◦\s])/u;
  const numbered = /^(?:[①-⑳]|[（(][0-9０-９]{1,2}[）)]|[0-9０-９]{1,2}…{1,2})\s*\S/u;
  const heading = /^H[1-6]$/;
  const titleKey = value => String(value || '').replace(/\s+/gu, ' ').trim();

  function removeMarker(element, searchChanges) {
    const original = element.textContent;
    const prefix = original.match(marker)?.[0];
    if (!prefix) return false;
    const walker = element.ownerDocument.createTreeWalker(element, 4);
    let remaining = prefix.length;
    for (let node = walker.nextNode(); node && remaining; node = walker.nextNode()) {
      const count = Math.min(remaining, node.length);
      node.deleteData(0, count);
      remaining -= count;
    }
    searchChanges.push([original.trim(), element.textContent.trim()]);
    return true;
  }

  function renderedSearch(text, changes) {
    if (typeof text !== 'string') return text;
    for (const [before, after] of changes) {
      const escaped = before.split(/\s+/u).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
      const matches = [...text.matchAll(new RegExp(escaped, 'gu'))];
      if (matches.length === 1) {
        const match = matches[0];
        text = text.slice(0, match.index) + after + text.slice(match.index + match[0].length);
      }
    }
    return text;
  }

  function replaceHeading(element, tag) {
    const replacement = element.ownerDocument.createElement(tag);
    for (const attr of element.attributes) replacement.setAttribute(attr.name, attr.value);
    while (element.firstChild) replacement.appendChild(element.firstChild);
    element.replaceWith(replacement);
  }

  function formatPage(page, sections, doc, counts) {
    const template = doc.createElement('template');
    template.innerHTML = page.html;
    const root = template.content;
    const searchChanges = [];
    const changesBefore = counts.total;
    const record = key => {
      counts[key] += 1;
      counts.total += 1;
    };

    // The list already supplies a marker, so remove the duplicate OCR glyph.
    for (const item of root.querySelectorAll('ul > li')) {
      if (item.closest('table, figure, pre, code, blockquote, [data-be-formatted]')) continue;
      if (item.querySelector('ul, ol, p, div, pre, code, br')) continue;
      if (removeMarker(item, searchChanges)) record('duplicateMarkers');
    }

    const blocks = Array.from(root.children);
    let pending = [];
    const flush = () => {
      if (pending.length >= 2) {
        const list = doc.createElement('ul');
        pending[0].before(list);
        for (const p of pending) {
          removeMarker(p, searchChanges);
          const li = doc.createElement('li');
          for (const attr of p.attributes) li.setAttribute(attr.name, attr.value);
          while (p.firstChild) li.appendChild(p.firstChild);
          list.appendChild(li);
          p.remove();
          record('listParagraphs');
        }
      }
      pending = [];
    };
    const chapterDoors = new Set();
    for (const element of blocks) {
      const text = element.textContent.trim();
      if (element.tagName === 'P' && marker.test(element.textContent) &&
          Array.from(element.attributes).every(attr => attr.name === 'id') &&
          !element.querySelector('br, pre, code, img, input')) {
        // Whitespace between paragraphs does not interrupt a list.
        if (pending.length && (pending.at(-1).nextElementSibling !== element ||
            pending.at(-1).textContent.trim()[0] !== text[0])) flush();
        pending.push(element);
        continue;
      }
      flush();
      if (element.matches('div.chapter-title') &&
          element.querySelector('h1')?.textContent.trim() &&
          !element.matches('[id]') && !element.querySelector('[id], a, img')) {
        const chapterKey = element.outerHTML.replace(/<p class="chapter-num">([^<]*)<\/p>/u,
          (_, number) => '<p class="chapter-num">' + number.normalize('NFKC') + '</p>');
        if (chapterDoors.has(chapterKey)) {
          element.remove();
          record('duplicateChapterDoors');
        } else {
          chapterDoors.add(chapterKey);
        }
      }
      if (!heading.test(element.tagName) || element.hasAttribute('data-be-formatted')) continue;
      const matching = sections.filter(section =>
        (element.id && [section.id, section.anchor].includes(element.id)) ||
        titleKey(section.title) === titleKey(text));
      // Numbered instructions that end as complete prose are list content.
      // Leave headings used by the published navigation in place.
      if (['H4', 'H5', 'H6'].includes(element.tagName) && matching.length === 0 &&
          text.length >= 28 && numbered.test(text) && text.endsWith('。') &&
          !element.querySelector('br, pre, code, img')) {
        replaceHeading(element, 'p');
        record('numberedProse');
      }
    }
    flush();
    if (counts.total !== changesBefore) {
      page.html = template.innerHTML;
      page.text = renderedSearch(page.text, searchChanges);
    }
  }

  function applyReaderFormatting(pages, nav, doc = document) {
    const counts = { total: 0, pages: 0, duplicateMarkers: 0, listParagraphs: 0,
      duplicateChapterDoors: 0, numberedProse: 0 };
    if (!pages || nav?.captureReading) return counts;
    const sectionsByPage = new Map();
    for (const section of nav?.sections || []) {
      const key = String(section.startFile);
      if (!sectionsByPage.has(key)) sectionsByPage.set(key, []);
      sectionsByPage.get(key).push(section);
    }
    for (const [number, page] of Object.entries(pages)) {
      if (!page?.html || !/(?:<li\b|<p\b|chapter-title|<h[456]\b)/i.test(page.html)) continue;
      if (!/chapter-title|<h[456]\b|<(?:p|li)\b[^>]*>(?:\s*<[^/!][^>]*>)*\s*[・•●▪◦]|&(?:#\d+|#x[\da-f]+|bull);/i.test(page.html)) continue;
      const before = counts.total;
      formatPage(page, sectionsByPage.get(number) || [], doc, counts);
      if (counts.total !== before) counts.pages += 1;
    }
    return counts;
  }

  window.applyReaderFormatting = applyReaderFormatting;
})();
