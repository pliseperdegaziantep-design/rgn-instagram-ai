// Sadece Plise Perde Gaziantep'in “Almadan önce 3 şey” önerileri.
// Kanıt, müşteri sorusu, kütüphane kimlikleri ve puanlar geçmişin parçasıdır.
const series = /(?<![\p{L}\d])(?:pl[iİı]se\s+perde\s+)?almadan\s+[öo]nce\s+(?:bu\s+)?(?:3|[üu][çc])\s+[şs]ey(?:\s+ser[iİı]s[iİı])?(?![\p{L}\d])/iu;
const episode = /(?<![\p{L}\d])(?:#?(?:part|b[öo]l[üu]m|k[ıiİ]s[ıiİ]m)[ \t.:#–—_-]*\d+|#?\d+\.?[ \t]*(?:b[öo]l[üu]m|k[ıiİ]s[ıiİ]m))(?![\p{L}\d])/giu;
const label = 'Almadan önce 3 şey';

function clean(s: string) {
  const t = s.normalize('NFC').replace(episode, '');
  if (t === s) return s;
  return t.replace(/\([ \t]*\)|\[[ \t]*\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/[·|:–—-](?: *[·|:–—-])+/g, '·')
    .replace(/^[ ·|:–—-]+|[ ·|:–—-]+$/gm, '')
    .replace(/ *· */g, ' · ').replace(/ +([,.!?])/g, '$1')
    .replace(/“[ ·:–—-]+/g, '“').replace(/[ ·:–—-]+”/g, '”').trim();
}

export function seriesTopic(topic: string) {
  if (!series.test(topic.normalize('NFC'))) return topic;
  const title = clean(topic);
  const match = series.exec(title);
  if (!match || match.index !== 0) return title;
  const subject = title.slice(match[0].length).replace(/^[\s·|:–—-]+/, '').replace(/^#\d+(?!\d)[\s·|:–—-]*/, '');
  return subject ? label + ' · ' + subject : label;
}

// Sadece yaratıcı metin alanlarını kopyala. İlk üretimde ve eski öneri
// takvime alınırken aynı kuralı kullan. Kaynak kaydı değiştirme.
function texts(row: Record<string, any>, fields: string[]) {
  const copy = { ...row };
  for (const k of fields) if (typeof copy[k] === 'string') copy[k] = clean(copy[k]);
  return copy;
}

export function unnumberedIdea(row: any) {
  if (typeof row?.topic !== 'string' || !series.test(row.topic.normalize('NFC'))) return row;
  const out = texts(row, ['hook_a','hook_b','box_a','box_b','flow','why','test_variable','format','question','caption',
    'audience','props','first','box']);
  out.topic = seriesTopic(row.topic);
  if (Array.isArray(row.hooks)) out.hooks = row.hooks.map((h: any) =>
    h && typeof h === 'object' ? texts(h, ['text']) : h);
  if (row.dopamin) out.dopamin = texts(row.dopamin, ['risk','soru','ters_kose','yeni_kanca']);
  for (const k of ['setup','proof','end']) {
    if (row[k] && typeof row[k] === 'object') out[k] = texts(row[k], ['shot','say','screen']);
  }
  return out;
}

export function displayIdea(row: any, ppg: boolean) {
  if (!ppg || row.status !== 'new') return row;
  const out = unnumberedIdea(row);
  if (out !== row && row.caption && !out.caption) out.caption = out.topic;
  return out;
}
