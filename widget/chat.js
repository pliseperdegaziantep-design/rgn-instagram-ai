/* RGN AI site satış botu — bağımsız, çerez kullanmaz; metinler yalnızca textContent ile basılır (HTML enjeksiyonu yok). */
(function () {
  'use strict';
  var me = document.currentScript || document.querySelector('script[data-key][src*="/widget/chat.js"]');
  if (!me || window.__rgnChat) return;
  window.__rgnChat = true;
  var KEY = me.getAttribute('data-key');
  var BASE = new URL(me.src).origin;
  var API = BASE + '/api/public/chat/' + encodeURIComponent(KEY);
  var SKEY = 'rgnchat:' + KEY;
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } },
    set: function (v) { try { localStorage.setItem(SKEY, JSON.stringify(v)); } catch (e) {} },
  };
  var state = store.get();
  state.log = state.log || [];

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function post(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Bir hata oluştu'); return j; });
    });
  }

  fetch(API + '/config').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(init).catch(function () {});

  function init(cfg) {
    var host = el('div');
    // Telefonda sitenin alttaki sabit çubuklarının (ör. "Ölçüye geç") üstünde dursun
    var mobileOffset = function () {
      if (window.innerWidth > 520) return 16;
      var vh = window.innerHeight, top = vh;
      [].forEach.call(document.querySelectorAll('body *'), function (el) {
        if (el === host || host.contains(el)) return;
        var cs = getComputedStyle(el);
        if ((cs.position === 'fixed' || cs.position === 'sticky') && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') {
          var r = el.getBoundingClientRect();
          if (r.bottom >= vh - 120 && r.bottom <= vh + 2 && r.height > 20 && r.height < vh * 0.45 && r.width > window.innerWidth * 0.6) top = Math.min(top, r.top);
        }
      });
      return Math.max(16, vh - top + 12);
    };
    host.style.cssText = 'position:fixed;right:max(14px, env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom));z-index:2147483000;transition:bottom .25s ease;';
    var lastOff = -1;
    var place = function () { var o = mobileOffset(); if (o !== lastOff) { lastOff = o; host.style.bottom = 'calc(' + o + 'px + env(safe-area-inset-bottom))'; } };
    setTimeout(place, 300); setTimeout(place, 2500); window.addEventListener('resize', place);
    if (window.innerWidth <= 520) { setInterval(function () { if (!document.hidden) place(); }, 2000); document.addEventListener('click', function () { setTimeout(place, 400); }, true); }
    document.body.appendChild(host);
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var c = cfg.color || '#F3AA00', K = '#262626';
    // Plisa simgesi: katlı "P" (sabit SVG; kullanıcı verisi içermez)
    var MARK = function (fg, bg) {
      return '<svg viewBox="0 0 72 72" width="100%" height="100%" aria-hidden="true">' + (bg ? '<circle cx="36" cy="36" r="36" fill="' + bg + '"/>' : '') +
        '<g class="fold"><path d="M22 16h18a14 14 0 0 1 0 28H32" fill="none" stroke="' + fg + '" stroke-width="8" stroke-linecap="round"/>' +
        '<path d="M22 14l6 5-6 5 6 5-6 5 6 5-6 5 6 5-6 5 6 4" fill="none" stroke="' + fg + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/></g></svg>';
    };
    function svgEl(cls, html) { var d = el('span', { class: cls, 'aria-hidden': 'true' }); d.innerHTML = html; return d; }
    // Markanın logosu (yalnızca https); yüklenemezse çizili simgeye döner
    var LOGO = typeof cfg.logo_url === 'string' && /^https:\/\//.test(cfg.logo_url) ? cfg.logo_url : null;
    var https = function (u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; };
    var MV = https(cfg.mascot_video_url), MP = https(cfg.mascot_poster_url);
    var calmMotion = false; try { calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    function mascotEl(cls) {
      var w = el('span', { class: cls + ' mz', 'aria-hidden': 'true' });
      if (MV && !calmMotion) {
        var v = document.createElement('video');
        v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('preload', 'auto');
        if (MP) v.poster = MP;
        v.src = MV;
        v.onerror = function () { if (MP) { w.innerHTML = ''; var i = document.createElement('img'); i.src = MP; i.alt = ''; w.appendChild(i); } };
        w.appendChild(v);
        setTimeout(function () { try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }, 50);
      } else {
        var im = document.createElement('img'); im.src = MP || MV; im.alt = ''; w.appendChild(im);
      }
      return w;
    }
    function logoEl(cls, fallback) {
      var w = el('span', { class: cls + ' lg', 'aria-hidden': 'true' });
      var im = document.createElement('img'); im.alt = ''; im.decoding = 'async'; im.src = LOGO;
      im.onerror = function () { w.innerHTML = fallback; w.classList.remove('lg'); };
      w.appendChild(im); return w;
    }
    var css = el('style', null,
      '*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
      '.fab{position:relative;width:64px;height:64px;border-radius:50%;border:0;padding:0;background:' + K + ';box-shadow:0 8px 24px rgba(0,0,0,.3);cursor:pointer;transition:transform .2s;display:grid;place-items:center}' +
      '.fab .ic{width:46px;height:46px;display:block}' +
      '.fab.has-logo{background:' + c + ';overflow:visible;animation:pfloat 3.2s ease-in-out infinite}' +
      '.fab.has-mz{width:78px;height:78px;background:' + c + ';box-shadow:0 10px 28px rgba(0,0,0,.32)}' +
      '.fab .ic.mz{width:78px;height:78px;border-radius:50%;overflow:hidden;display:block;border:3px solid #fff}' +
      '.fab .ic.mz video,.fab .ic.mz img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.av.mz{border-radius:50%;overflow:hidden;background:' + c + '}.av.mz img,.av.mz video{width:100%;height:100%;object-fit:cover;transform:scale(1.35);transform-origin:50% 30%;border-radius:50%}' +
      '.fab.has-mz .bub{left:-6px;top:-4px}' +
      '@media (max-width:520px){.fab.has-mz{width:66px;height:66px}.fab .ic.mz{width:66px;height:66px}}' +
      '.fab .ic.lg{width:64px;height:64px;border-radius:50%;overflow:hidden;position:relative;box-shadow:inset 0 0 0 3px rgba(255,255,255,.85)}' +
      '.fab .ic.lg img{width:100%;height:100%;object-fit:contain;transform-origin:50% 60%;padding:3px;display:block;animation:plogo 6s ease-in-out infinite;transform-origin:50% 60%}' +
      '.fab .ic.lg::after{content:"";position:absolute;top:-20%;left:-60%;width:40%;height:140%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.75),transparent);transform:skewX(-18deg);animation:pshine 4.5s ease-in-out infinite}' +
      '.fab .bub{position:absolute;left:-6px;top:-4px;width:26px;height:26px;border-radius:50%;background:' + K + ';border:2px solid #fff;display:grid;place-items:center;animation:pbub 3.2s ease-in-out infinite}' +
      '.fab .bub svg{width:14px;height:14px}' +
      '@keyframes pfloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}' +
      '@keyframes plogo{0%,62%,100%{transform:rotate(0) scale(1)}68%{transform:rotate(-9deg) scale(1.06)}74%{transform:rotate(8deg) scale(1.06)}80%{transform:rotate(-4deg) scale(1.03)}86%{transform:rotate(0) scale(1)}}' +
      '@keyframes pshine{0%,55%{left:-60%}75%,100%{left:130%}}' +
      '@keyframes pbub{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}' +
      '.fab.has-logo:hover{transform:scale(1.08);animation-play-state:paused}' +
      '.fab.calm.has-logo{animation-duration:6s}.fab.calm .ic.lg::after{animation-duration:9s}' +
      '.av.lg{border-radius:50%;background:' + c + '}.av.lg img{width:100%;height:100%;object-fit:cover;display:block;border-radius:50%}' +
      '@media (prefers-reduced-motion:reduce){.fab.has-logo,.fab .ic.lg img,.fab .ic.lg::after,.fab .bub,.fab::before,.fab::after{animation:none!important}}' +
      '.fab:hover{transform:scale(1.07) rotate(-4deg)}' +
      '.fold{transform-box:fill-box;transform-origin:50% 0;animation:plfold 3.6s ease-in-out infinite}' +
      '@keyframes plfold{0%,55%,100%{transform:scaleY(1)}70%{transform:scaleY(.6)}85%{transform:scaleY(1)}}' +
      '.fab::before,.fab::after{content:"";position:absolute;inset:0;border-radius:50%;border:3px solid ' + c + ';animation:rgnpulse 2.6s ease-out infinite;pointer-events:none}' +
      '.fab::after{animation-delay:1.3s}' +
      '.fab.calm::before,.fab.calm::after{display:none}.fab.calm .fold{animation-duration:7s}' +
      '@keyframes rgnpulse{0%{transform:scale(1);opacity:.8}100%{transform:scale(1.65);opacity:0}}' +
      '.dot{position:absolute;top:1px;right:1px;width:16px;height:16px;border-radius:50%;background:#e11d48;border:2px solid #fff}' +
      '.teaser{position:absolute;right:0;bottom:78px;width:max-content;max-width:min(270px,calc(100vw - 40px));background:#fff;color:#1d1d1d;border-radius:16px 16px 4px 16px;box-shadow:0 10px 30px rgba(0,0,0,.2);padding:12px 32px 12px 14px;font-size:14px;line-height:1.38;cursor:pointer;animation:rgnin .4s cubic-bezier(.2,.9,.3,1.3);border-left:4px solid ' + c + '}' +
      '.teaser b{display:block;margin-bottom:2px;font-size:14.5px}.teaser b i{font-style:normal;color:#E08E00}.teaser .tx{position:absolute;top:5px;right:7px;border:0;background:none;font-size:17px;color:#888;cursor:pointer}' +
      '@keyframes rgnin{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}' +
      '@media (prefers-reduced-motion: reduce){.fab::before,.fab::after{animation:none;display:none}.teaser{animation:none}.fold,.td i{animation:none}}' +
      '.panel{position:absolute;right:0;bottom:76px;width:min(380px,calc(100vw - 32px));height:min(580px,calc(100vh - 110px));background:#fff;color:#1b1f24;border-radius:20px;box-shadow:0 16px 48px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;transform-origin:bottom right}' +
      '.panel.open{display:flex;animation:plopen .32s cubic-bezier(.2,.9,.3,1)}' +
      '@keyframes plopen{from{opacity:0;clip-path:inset(100% 0 0 0 round 20px)}to{opacity:1;clip-path:inset(0 0 0 0 round 20px)}}' +
      '.hd{background:' + K + ';color:#fff;padding:12px 12px 12px 14px;display:flex;align-items:center;gap:11px}' +
      '.av{position:relative;width:42px;height:42px;flex:none;display:block}.av .on{position:absolute;right:-1px;bottom:1px;width:11px;height:11px;border-radius:50%;background:#22c55e;border:2px solid ' + K + '}' +
      '.ttl{flex:1;min-width:0}.hd b{font-size:16px;letter-spacing:-.01em}.hd small{display:block;opacity:.7;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.x{background:rgba(255,255,255,.08);border:0;color:#fff;font-size:20px;width:34px;height:34px;border-radius:50%;cursor:pointer}' +
      '.rail{height:6px;flex:none;background:repeating-linear-gradient(90deg,' + c + ' 0 10px,#C98500 10px 20px)}' +
      '.log{flex:1;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:8px;background:#faf8f3}' +
      '.m{max-width:85%;padding:10px 13px;border-radius:16px;font-size:14px;line-height:1.42;white-space:pre-wrap;word-wrap:break-word;animation:rgnin .25s ease-out}' +
      '.m a{color:inherit;text-decoration:underline;font-weight:600}' +
      '.u{align-self:flex-end;background:' + c + ';color:#1d1d1d;font-weight:500;border-bottom-right-radius:5px}.b{align-self:flex-start;background:#fff;border:1px solid #ece8de;border-bottom-left-radius:5px}' +
      '.td{display:flex;gap:4px;padding:12px 14px}.td i{width:7px;height:7px;border-radius:50%;background:#c9c2b3;animation:pldot 1.2s infinite}.td i:nth-child(2){animation-delay:.15s}.td i:nth-child(3){animation-delay:.3s}' +
      '@keyframes pldot{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-4px);opacity:1}}' +
      '.chips{align-self:stretch;display:flex;flex-wrap:wrap;gap:6px}.chips button{font-size:13px;font-weight:600;border-radius:999px;padding:8px 12px;border:1.5px solid ' + K + ';background:#fff;color:' + K + ';cursor:pointer}.chips button:hover{background:' + K + ';color:#fff}' +
      '.ft{border-top:1px solid #eee;padding:9px;display:flex;gap:7px;align-items:center;background:#fff}.ft input{flex:1;border:1px solid #ddd;border-radius:999px;padding:11px 15px;font-size:14px;outline:none}.ft input:focus{border-color:' + c + ';box-shadow:0 0 0 3px rgba(243,170,0,.2)}' +
      '.ft button{border:0;background:' + c + ';color:' + K + ';width:42px;height:42px;border-radius:50%;cursor:pointer;display:grid;place-items:center;flex:none}.ft button svg{width:18px;height:18px}' +
      '.note{font-size:10.5px;color:#8a8577;padding:0 12px 8px;background:#fff}.note a{color:#8a8577}' +
      '.act{align-self:flex-start;display:flex;gap:6px;flex-wrap:wrap}.act a,.act button{font-size:13px;font-weight:600;border-radius:999px;padding:8px 13px;border:1.5px solid ' + K + ';background:#fff;color:' + K + ';cursor:pointer;text-decoration:none}' +
      '.act .wa{background:#25d366;border-color:#25d366;color:#fff}' +
      '.form{align-self:stretch;background:#fff;border:1px solid #ece8de;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:7px}.form input,.form textarea{border:1px solid #ddd;border-radius:10px;padding:9px;font-size:13px}.form label{font-size:11.5px;color:#374151;display:flex;gap:6px;align-items:flex-start}.form .err{color:#b91c1c;font-size:12px}.form button{border:0;background:' + K + ';color:#fff;border-radius:10px;padding:10px;cursor:pointer;font-weight:600}' +
      /* Telefon: tam ekran sohbet, 16px yazı (iOS yakınlaştırmaz), güvenli alan payları, açıkken balon gizli */
      '@media (max-width:520px){' +
        '.panel{position:fixed;left:0;top:0;right:0;bottom:auto;width:100vw;height:var(--vvh,100dvh);max-height:none;border-radius:0}' +
        '.panel.open{animation:none}' +
        '.hd{padding:calc(10px + env(safe-area-inset-top)) 12px 10px 14px}' +
        '.x{font-size:24px;width:40px;height:40px}' +
        '.log{padding:12px 10px}.m{max-width:88%;font-size:15px}' +
        '.ft{padding:8px 8px calc(8px + env(safe-area-inset-bottom))}' +
        '.ft input{font-size:16px;padding:12px 15px}' +
        '.form input,.form textarea{font-size:16px}' +
        '.note{font-size:10px;padding:0 10px 6px}' +
        '.panel.open ~ .fab,.panel.open ~ .teaser{display:none}' +
        '.fab{width:58px;height:58px}.fab .ic{width:42px;height:42px}' +
        '.teaser{bottom:72px;max-width:calc(100vw - 32px);font-size:13.5px}' +
      '}');
    root.appendChild(css);
    var fab = el('button', { class: 'fab', 'aria-label': (cfg.bot_name || 'Asistan') + ' ile sohbeti aç' });
    if (MV || MP) {
      fab.classList.add('has-mz');
      fab.appendChild(mascotEl('ic'));
      fab.appendChild(svgEl('bub', '<svg viewBox="0 0 24 24"><path d="M4 5h16v10H9l-5 4z" fill="' + c + '"/></svg>'));
    } else if (LOGO) {
      fab.classList.add('has-logo');
      fab.appendChild(logoEl('ic', MARK(c)));
      fab.appendChild(svgEl('bub', '<svg viewBox="0 0 24 24"><path d="M4 5h16v10H9l-5 4z" fill="' + c + '"/></svg>'));
    } else fab.appendChild(svgEl('ic', MARK(c)));
    var dot = el('span', { class: 'dot', 'aria-hidden': 'true' });
    if (!state.opened) fab.appendChild(dot); else fab.classList.add('calm');
    var teaser = null;
    function hideTeaser() { if (teaser) { teaser.remove(); teaser = null; } }
    // Bir kez, birkaç saniye sonra kısa davet balonu (kapatılırsa bu oturumda tekrar çıkmaz)
    var seen = false; try { seen = sessionStorage.getItem(SKEY + ':t') === '1'; } catch (e) {}
    if (!state.opened && !seen) setTimeout(function () {
      if (panel.classList.contains('open')) return;
      teaser = el('div', { class: 'teaser', role: 'status' });
      var tb = el('b', null, 'Merhaba, ben '); tb.appendChild(el('i', null, cfg.bot_name || 'Plisa')); tb.appendChild(document.createTextNode('! 👋'));
      teaser.appendChild(tb);
      teaser.appendChild(el('span', null, 'Perde seçimi, ölçü ve fiyat için buradayım.'));
      var tx = el('button', { class: 'tx', 'aria-label': 'Kapat' }, '×');
      tx.onclick = function (e) { e.stopPropagation(); hideTeaser(); try { sessionStorage.setItem(SKEY + ':t', '1'); } catch (er) {} };
      teaser.appendChild(tx);
      teaser.onclick = function () { hideTeaser(); fab.click(); };
      root.appendChild(teaser);
    }, (MV || MP) ? 2500 : (window.innerWidth > 520 ? 5000 : 9000));
    var panel = el('div', { class: 'panel', role: 'dialog', 'aria-label': cfg.bot_name });
    var hd = el('div', { class: 'hd' });
    var av = (MP ? (function () { var w = el('span', { class: 'av mz', 'aria-hidden': 'true' }); var i = document.createElement('img'); i.src = MP; i.alt = ''; w.appendChild(i); return w; })() : LOGO ? logoEl('av', MARK(K, c)) : svgEl('av', MARK(K, c))); av.appendChild(el('span', { class: 'on' }));
    var t = el('div', { class: 'ttl' });
    t.appendChild(el('b', null, cfg.bot_name || 'Plisa'));
    t.appendChild(el('small', null, 'Yapay zekâ destekli perde danışmanı'));
    var x = el('button', { class: 'x', 'aria-label': 'Kapat' }, '×');
    hd.appendChild(av); hd.appendChild(t); hd.appendChild(x);
    var rail = el('div', { class: 'rail', 'aria-hidden': 'true' });
    var log = el('div', { class: 'log', 'aria-live': 'polite' });
    var ft = el('form', { class: 'ft' });
    var inp = el('input', { type: 'text', maxlength: '800', placeholder: 'Sorunuzu ya da ölçünüzü yazın…', 'aria-label': 'Mesaj' });
    var send = svgEl('', '<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2.5-6.5z" fill="currentColor"/></svg>');
    var sendBtn = el('button', { type: 'submit', 'aria-label': 'Gönder' }); sendBtn.appendChild(send);
    ft.appendChild(inp); ft.appendChild(sendBtn);
    var note = el('div', { class: 'note' }, 'Yapay zekâ yanıtları hata içerebilir; fiyat ve ölçü ustamızca kesinleştirilir. Sohbet hizmet için kaydedilir. ');
    if (cfg.privacy_url && /^https?:\/\//.test(cfg.privacy_url)) note.appendChild(el('a', { href: cfg.privacy_url, target: '_blank', rel: 'noopener' }, 'Aydınlatma metni'));
    panel.appendChild(hd); panel.appendChild(rail); panel.appendChild(log); panel.appendChild(ft); panel.appendChild(note);
    root.appendChild(panel); root.appendChild(fab);

    function add(role, text) {
      var m = el('div', { class: 'm ' + (role === 'user' ? 'u' : 'b') });
      // Bot yanıtındaki https adreslerini tıklanabilir yap (yalnızca metin düğümü + <a>; HTML yorumlanmaz)
      var s = String(text == null ? '' : text), re = /https:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g, last = 0, mt;
      while (role !== 'user' && (mt = re.exec(s))) {
        if (mt.index > last) m.appendChild(document.createTextNode(s.slice(last, mt.index)));
        m.appendChild(el('a', { href: mt[0], target: '_blank', rel: 'noopener' }, mt[0].replace(/^https:\/\/(www\.)?/, '')));
        last = mt.index + mt[0].length;
      }
      if (last < s.length) m.appendChild(document.createTextNode(s.slice(last)));
      log.appendChild(m); log.scrollTop = log.scrollHeight; return m;
    }
    function actions(r) {
      var a = el('div', { class: 'act' });
      var oo = r.order_options;
      if (oo) {
        if (oo.whatsapp_url && /^https:\/\/wa\.me\/\d+$/.test(oo.whatsapp_url)) a.appendChild(el('a', { class: 'wa', href: oo.whatsapp_url, target: '_blank', rel: 'noopener' }, 'WhatsApp sipariş hattı'));
        if (oo.site_url && /^https:\/\//.test(oo.site_url)) a.appendChild(el('a', { href: oo.site_url, target: '_blank', rel: 'noopener' }, 'Web sitesinden sipariş'));
      }
      if (r.whatsapp_url && /^https:\/\/wa\.me\/\d+$/.test(r.whatsapp_url)) a.appendChild(el('a', { class: 'wa', href: r.whatsapp_url, target: '_blank', rel: 'noopener' }, 'WhatsApp’tan yaz'));
      if (r.ask_contact && !state.lead) { var b = el('button', { type: 'button' }, 'Beni arayın'); b.onclick = function () { a.remove(); leadForm(); }; a.appendChild(b); }
      if (a.childNodes.length) { log.appendChild(a); log.scrollTop = log.scrollHeight; }
    }
    function leadForm() {
      var f = el('form', { class: 'form' });
      f.appendChild(el('b', null, 'Size dönüş yapalım'));
      var n = el('input', { placeholder: 'Adınız', maxlength: '120', required: '' });
      var p = el('input', { placeholder: 'Cep telefonu (05xx…)', inputmode: 'tel', maxlength: '20', required: '' });
      var ci = el('input', { placeholder: 'İl (ör. Gaziantep)', maxlength: '60' });
      var di = el('input', { placeholder: 'İlçe / semt', maxlength: '60' });
      var hp = el('input', { tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' }); hp.style.cssText = 'position:absolute;left:-9999px';
      var lb = el('label'); var cb = el('input', { type: 'checkbox' }); lb.appendChild(cb);
      lb.appendChild(el('span', null, 'Bilgilerimin talebimle ilgili benimle iletişime geçilmesi amacıyla işlenmesini kabul ediyorum.'));
      var er = el('div', { class: 'err' }); var sb = el('button', { type: 'submit' }, 'Gönder');
      [n, p, ci, di, hp, lb, er, sb].forEach(function (x) { f.appendChild(x); });
      f.onsubmit = function (ev) {
        ev.preventDefault(); er.textContent = ''; sb.disabled = true;
        post('/lead', { token: state.token, name: n.value, phone: p.value, city: ci.value || undefined, district: di.value || undefined, consent: cb.checked === true ? true : undefined, website: hp.value || undefined })
          .then(function (r) { state.lead = true; store.set(state); f.remove(); add('bot', r.message); })
          .catch(function (e) { er.textContent = e.message; sb.disabled = false; });
      };
      log.appendChild(f); log.scrollTop = log.scrollHeight; n.focus();
    }
    var chips = null;
    function quick() {
      chips = el('div', { class: 'chips' });
      ['Fiyat öğrenmek istiyorum', 'Ölçü konusunda yardım', 'Perde seçelim', 'Siparişimle ilgili destek'].forEach(function (q) {
        var b = el('button', { type: 'button' }, q);
        b.onclick = function () { inp.value = q; ft.requestSubmit ? ft.requestSubmit() : ft.onsubmit(new Event('submit')); };
        chips.appendChild(b);
      });
      log.appendChild(chips);
    }
    if (!state.log.length) { add('bot', cfg.welcome); quick(); }
    state.log.forEach(function (m) { add(m.r, m.t); });

    // Klavye açıldığında (mobil) pencere görünen alana sığsın, yazma kutusu klavyenin altında kalmasın
    function fitViewport() {
      var vv = window.visualViewport;
      if (!vv) return;
      host.style.setProperty('--vvh', vv.height + 'px');
      if (window.innerWidth <= 520 && panel.classList.contains('open')) panel.style.top = vv.offsetTop + 'px'; else panel.style.top = '';
      log.scrollTop = log.scrollHeight;
    }
    if (window.visualViewport) { window.visualViewport.addEventListener('resize', fitViewport); window.visualViewport.addEventListener('scroll', fitViewport); }
    // Mobilde tam ekranken arkadaki sayfa kaymasın
    function lockScroll(on) { if (window.innerWidth <= 520) document.documentElement.style.overflow = on ? 'hidden' : ''; }
    fab.onclick = function () {
      panel.classList.toggle('open'); hideTeaser(); fitViewport(); lockScroll(panel.classList.contains('open'));
      if (panel.classList.contains('open')) { if (window.innerWidth > 520) inp.focus(); if (!state.opened) { state.opened = true; store.set(state); } dot.remove(); fab.classList.add('calm'); try { sessionStorage.setItem(SKEY + ':t', '1'); } catch (e) {} }
    };
    x.onclick = function () { panel.classList.remove('open'); lockScroll(false); fitViewport(); };
    var busy = false;
    ft.onsubmit = function (ev) {
      ev.preventDefault();
      var text = inp.value.trim(); if (!text || busy) return;
      busy = true; inp.value = ''; add('user', text);
      if (chips) { chips.remove(); chips = null; }
      var w = el('div', { class: 'm b td', 'aria-label': 'Yazıyor' }); w.appendChild(el('i')); w.appendChild(el('i')); w.appendChild(el('i')); log.appendChild(w); log.scrollTop = log.scrollHeight;
      var t0 = Date.now();
      post('/message', { token: state.token, text: text, page: location.href.slice(0, 500) })
        .then(function (r) {
          // İnsan gibi: yazıyor göstergesi cevabın uzunluğuna göre kısa bir süre görünsün (en fazla 4 sn)
          var want = Math.min(4000, 900 + String(r.reply || '').length * 18), left = want - (Date.now() - t0);
          return left > 0 ? new Promise(function (res) { setTimeout(function () { res(r); }, left); }) : r;
        })
        .then(function (r) {
          w.remove(); add('bot', r.reply); state.token = r.token;
          state.log.push({ r: 'user', t: text }, { r: 'bot', t: r.reply }); state.log = state.log.slice(-40); store.set(state);
          actions(r);
        })
        .catch(function (e) { w.textContent = (e && e.message && e.message !== 'Failed to fetch' ? e.message : 'Bağlantı kurulamadı.') + ' Mesajınız korundu, tekrar göndermek için gönder düğmesine basın.'; w.classList.remove('td'); if (!inp.value) inp.value = text; })
        .then(function () { busy = false; });
    };
  }
})();
