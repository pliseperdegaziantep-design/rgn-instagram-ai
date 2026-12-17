import React, { useState } from 'react';
import './ppg-director.css';

type Hook = { text: string; type: string; score: number };
type Idea = { id: string; topic: string; kind: string; flow: string; hook_a: string; hooks: Hook[]; evidence: string;
  why: string; caption: string; format: string; test_variable: string; box_a: string };
type Props = {
  plans: Idea[]; edit: boolean; approve: boolean; busy: string | null;
  at: (id: string) => string; setAt: (id: string, date: string) => void;
  schedule: (i: Idea, opening: number) => void; dismiss: (i: Idea) => void;
};
const labels: Record<string, string> = {
  merak: 'Merak', sonuc: 'Sonuç', problem: 'Sorun', beklenti_kirma: 'Ters köşe',
  hikaye_otorite: 'Hikâye', meydan_okuma: 'Tahmin', sayi: 'Liste',
};

export function PpgDirector(props: Props) {
  const [selected, select] = useState('');
  const idea = props.plans.find(p => p.id === selected) ?? props.plans[0];
  return <section className="ppg-director card">
    <div className="ppg-tag">Önceki çekim fikirleri · legacy-unknown</div>
    <h2>Önceki planlara dön</h2>
    <p>Eski kanca puanları kendi dönemine aittir. Yeni fikir puanıyla karşılaştırma.</p>
    {idea && <>
      <div className="ppg-rail" role="group" aria-label="Çekim planı seç">
        {props.plans.map((p, n) => <button key={p.id} onClick={() => select(p.id)} aria-pressed={p.id === idea.id}>
          <small>{n === 0 ? 'İlk öneri' : 'Fikir ' + (n + 1)} · {p.kind === 'kanitli' ? 'Referanslı' : 'Deney'}</small>
          <b>{p.topic}</b>
        </button>)}
      </div>
      <Shoot key={idea.id} idea={idea} actions={props} />
    </>}
  </section>;
}

function Shoot({ idea, actions: p }: { idea: Idea; actions: Props }) {
  const [opening, setOpening] = useState(0);
  const [message, notify] = useState('');
  const hook = idea.hooks[opening];
  const flow = idea.flow.replace('“' + idea.hook_a + '”', () => '“' + hook.text + '”');
  const lines = flow.split('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText([idea.topic, idea.format, flow].join('\n'));
      notify('Çekim planı kopyalandı.');
    } catch { notify('Panoya erişilemedi. Metni seçerek kopyalayabilirsin.'); }
  }
  return <article>
    <div className="ppg-slate">
      <small>{idea.format} · 20 sn</small>
      <h3>{idea.topic}</h3>
      <p>{idea.why}</p>
      <span className="ppg-cover">{idea.box_a}</span>
    </div>
    <h4>İlk iki saniyede ne söyleyeceksin?</h4>
    <div className="ppg-options" role="group" aria-label="Açılış seç">
      {idea.hooks.map((h,n) => <button type="button" key={n} aria-pressed={opening === n} onClick={() => { setOpening(n); notify(''); }}>
        <small>{'ABC'[n]} · {labels[h.type] || h.type} · {h.score}/100</small>
        <b>“{h.text}”</b>
      </button>)}
    </div>
    <p className="faint">Puan, açılışın editoryal değerlendirmesidir. {idea.test_variable}</p>
    <div className="ppg-grid">
      <div>
        <h4>Telefonu dik tut · Çekim sırası</h4>
        {lines.slice(0,4).map((line,n) => {
          const [time,...rest] = line.split(' · ');
          const body = rest.join(' · ');
          const match = body.match(/^(.*?) · “(.*)” · Ekran — (.*)$/);
          return <div className="ppg-shot" key={n}>
            <strong>{time}</strong>
            <div>{match ? <>{match[1]}<b>“{match[2]}”</b><small>Ekran yazısı · {match[3]}</small></> : body}</div>
          </div>;
        })}
        <button className="btn sm" onClick={copy}>Seçili planı kopyala</button> <span role="status" className="faint">{message}</span>
      </div>
      <div className="ppg-side">
        <h4>Çekim notları</h4>
        {lines.slice(4).map((line,n) => <p key={n}>{line}</p>)}
        <h4>{idea.kind === 'kanitli' ? 'Geçmiş video referansı' : 'Yeni deney'}</h4>
        <p>{idea.evidence}</p>
        <details><summary>Paylaşım açıklaması</summary><p style={{whiteSpace:'pre-wrap'}}>{idea.caption}</p></details>
      </div>
    </div>
    <div className="ppg-foot">
      {p.approve && <>
        <input aria-label="İstanbul saatiyle çekim tarihi" type="datetime-local" value={p.at(idea.id)} onChange={e => p.setAt(idea.id, e.target.value)} />
        <button className="btn primary" disabled={p.busy === idea.id} onClick={() => p.schedule(idea, opening)}>
          {'ABC'[opening]} ile takvime al
        </button>
      </>}
      {p.edit && <button className="btn ghost" onClick={() => p.dismiss(idea)}>Fikri kaldır</button>}
      <small>Ürün iddialarını, görüntü izinlerini ve sesi kontrol et. Bu plan otomatik yayın kapalı olarak kaydedilir.</small>
    </div>
  </article>;
}
