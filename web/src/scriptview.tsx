// Senaryo metnini renkli ve okunur gösterir: kancalar, ekran yazıları (sarı kutu), konuşma yerleri, açıklama
import React from 'react';

const MARK = '═══ AÇIKLAMA (paylaşılır) ═══';

function Speech({ text }: { text: string }) {
  // Tırnak içindeki cümleler = Ferhat'ın kameraya söyleyeceği yerler
  const parts = text.split(/("[^"]+"|“[^”]+”)/g);
  return <>{parts.map((p, i) => /^["“]/.test(p) ? <span key={i} className="sv-say">🎤 {p.replace(/^["“]|["”]$/g, '')}</span> : <span key={i}>{p}</span>)}</>;
}

export function ScriptView({ body }: { body: string }) {
  const s = String(body ?? '');
  const i = s.indexOf(MARK);
  const script = i >= 0 ? s.slice(0, i) : s;
  const caption = i >= 0 ? s.slice(i + MARK.length).trim() : '';
  const lines = script.split('\n').map((l) => l.trim()).filter(Boolean);
  const out: React.ReactNode[] = [];
  // KONUŞMA / AKIŞ bölümü birden çok satıra yayılabilir: sonraki başlığa kadar olan satırlar adımlardır
  const isHead = (l: string) => /^(🎬|ÇEKİM SENARYOSU|KANCA\s*[AB]\s*:|SARI KUTU\s*[AB]\s*:|KONUŞMA|KURALLAR|YENİDEN DERLEME|KANIT\s*:|SORU\s*:|NEDEN\s*:|EDİT|TEST\s*:)/i.test(l);
  const splitSteps = (t: string) => t.split(/\s*→\s*|\s+(?=\d{1,2}\)\s)/).map((x) => x.trim()).filter(Boolean);
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    let m: RegExpMatchArray | null;
    if (/^🎬|ÇEKİM SENARYOSU/.test(l)) out.push(<div key={k} className="sv-head">🎬 Çekim senaryosu <span>(paylaşılmaz)</span></div>);
    else if ((m = l.match(/^KANCA\s*([AB])\s*:\s*(.*)$/i))) out.push(
      <div key={k} className={`sv-hook sv-${m[1].toLowerCase()}`}><b>KANCA {m[1].toUpperCase()}</b><span className="sv-hint">{m[1].toUpperCase() === 'A' ? 'Bütün platformlar' : 'Yedek · A tutmazsa denenir'}</span><div className="sv-line"><Speech text={m[2]} /></div></div>,
    );
    else if ((m = l.match(/^SARI KUTU\s*([AB])\s*:\s*(.*)$/i))) out.push(
      <div key={k} className="sv-box"><span className="sv-lbl">EKRAN YAZISI {m[1].toUpperCase()}</span><span className="sv-sticker">{m[2]}</span></div>,
    );
    else if ((m = l.match(/^KONUŞMA\s*\/?\s*AKIŞ\s*:?\s*(.*)$/i))) {
      let steps = splitSteps(m[1]);
      while (k + 1 < lines.length && !isHead(lines[k + 1])) steps = steps.concat(splitSteps(lines[++k]));
      out.push(
        <div key={k} className="sv-talk"><b>🎙 KONUŞMA / AKIŞ</b>
          <ol>{steps.map((st, j) => <li key={j}><Speech text={st.replace(/^\d{1,2}\)\s*/, '')} /></li>)}</ol>
        </div>,
      );
    } else if ((m = l.match(/^KANIT\s*:\s*(.*)$/i))) out.push(<div key={k} className="sv-proof">📈 <b>Kanıt:</b> {m[1]}</div>);
    else if (/^KURALLAR/i.test(l)) out.push(<details key={k} className="sv-rules"><summary>Kurallar</summary>{l.replace(/^KURALLAR\s*:\s*/i, '')}</details>);
    else if (/^YENİDEN DERLEME/i.test(l)) out.push(<div key={k} className="sv-re">🔁 {l}</div>);
    else out.push(<div key={k} className="sv-meta">{l}</div>);
  }
  return (
    <div className="sv">
      <div className="sv-legend"><span className="sv-a">Kanca A</span><span className="sv-b">Kanca B</span><span className="sv-y">Ekran yazısı</span><span className="sv-g">🎤 Söyleyeceğin</span><span className="sv-c">Açıklama</span></div>
      {out}
      {caption && <div className="sv-cap"><b>📣 PAYLAŞIM AÇIKLAMASI</b><div>{caption}</div></div>}
    </div>
  );
}
