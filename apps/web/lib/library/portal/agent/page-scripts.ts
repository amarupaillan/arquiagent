/**
 * Lo que se corre dentro de la página del portal. Va como texto, y no como funciones de TypeScript,
 * porque al compilar la app se les agregan ayudas que en la otra página no existen.
 *
 * Nada de lo que hay en la página se trata como una orden: de aquí salen datos, y qué se hace con ellos
 * lo decide `sign-in.ts` y `gather.ts`.
 */

const HELPERS = String.raw`
  function shown(el) {
    if (el.disabled || el.type === 'hidden') return false;
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
      var style = window.getComputedStyle(node);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    }
    return true;
  }
  function all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }
  function nameOf(el) {
    return [el.name, el.id, el.getAttribute('autocomplete'), el.placeholder,
      el.getAttribute('aria-label')].join(' ').toLowerCase();
  }
  function passwordField() {
    return all('input[type=password]').filter(shown)[0] || null;
  }
  function codeField() {
    return all('input').filter(function (el) {
      return shown(el) && el.type !== 'password' && el.type !== 'checkbox' &&
        /one-time-code|\botp\b|verification|verificaci|\bmfa\b|2fa|passcode|auth(entication)?[-_ ]?code/.test(nameOf(el));
    })[0] || null;
  }
  function userField() {
    var fields = all('input').filter(function (el) {
      return shown(el) && /^(text|email|tel|)$/.test(el.type || '') && !/search|suche|buscar/.test(nameOf(el));
    });
    var named = fields.filter(function (el) {
      return el.type === 'email' || /user|mail|login|benutzer|usuario|correo|account/.test(nameOf(el));
    })[0];
    if (named) return named;
    var password = passwordField();
    var form = password && password.form;
    return (form && fields.filter(function (el) { return el.form === form; })[0]) || null;
  }
  function captcha() {
    return all('iframe[src]').some(function (el) {
      return /recaptcha|hcaptcha|challenges\.cloudflare|arkoselabs|captcha-delivery/.test(el.src) &&
        !/size=invisible/.test(el.src) && shown(el);
    });
  }
  function put(el, value) {
    var set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (set && set.set) set.set.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function originOf(address) {
    try { return new URL(address, location.href).origin; } catch (e) { return ''; }
  }
  // Manda el formulario después de contestar: si no, la página cambia y la respuesta se pierde.
  function submit(el, origins) {
    var form = el.form;
    var root = form || document;
    var button = all('button, input[type=submit]', root).filter(function (item) {
      return shown(item) && (item.type === 'submit' ||
        (!form && /log ?in|sign ?in|anmelden|ingresar|entrar|iniciar|continu|next|siguiente|weiter/i
          .test(item.textContent || item.value)));
    })[0];
    if (form) {
      var to = (button && button.getAttribute('formaction')) || form.getAttribute('action') || location.href;
      if (origins.indexOf(originOf(to)) < 0) return false;
      // Si el código de la página no corre, una clave nunca viaja en la dirección.
      if (form.querySelector('input[type=password]')) {
        form.method = 'post';
        if (button) button.removeAttribute('formmethod');
      }
    }
    if (!button && !form) return false;
    window.__sent = true;
    setTimeout(function () {
      if (button) button.click();
      else if (form.requestSubmit) form.requestSubmit();
      else form.submit();
    }, 30);
    return true;
  }
`;

export interface Look {
  href: string;
  ready: boolean;
  /** Es la misma página en que se escribió la clave. */
  sent: boolean;
  user: boolean;
  password: boolean;
  code: boolean;
  captcha: boolean;
}
export const LOOK = `function () { ${HELPERS}
  return {
    href: location.href,
    ready: document.readyState === 'complete',
    sent: window.__sent === true,
    user: userField() !== null,
    password: passwordField() !== null,
    code: codeField() !== null,
    captcha: captcha()
  };
}`;

/** `moved`: la página no es la de ingreso, o manda el formulario a otro sitio. No se escribió nada. */
export type Filled = "sent" | "moved" | "no_field";

/** La dirección se revisa en la misma llamada que escribe: entre medio la página no puede cambiar. */
export const FILL_USER = `function (origins, user) { ${HELPERS}
  if (origins.indexOf(location.origin) < 0) return 'moved';
  var field = userField();
  if (!field) return 'no_field';
  put(field, user);
  return submit(field, origins) ? 'sent' : 'moved';
}`;

export const FILL_LOGIN = `function (origins, user, password) { ${HELPERS}
  if (origins.indexOf(location.origin) < 0) return 'moved';
  var secret = passwordField();
  if (!secret) return 'no_field';
  var form = secret.form;
  if (form && origins.indexOf(originOf(form.getAttribute('action') || location.href)) < 0) return 'moved';
  var field = userField();
  if (field && !field.readOnly) put(field, user);
  put(secret, password);
  return submit(secret, origins) ? 'sent' : 'moved';
}`;

export const FILL_CODE = `function (origins, code) { ${HELPERS}
  if (origins.indexOf(location.origin) < 0) return 'moved';
  var field = codeField();
  if (!field) return 'no_field';
  put(field, code);
  return submit(field, origins) ? 'sent' : 'moved';
}`;

export interface PageLink {
  href: string;
  text: string;
  /** Lo que dice la fila o la tarjeta donde está. */
  near: string;
}
export interface Snapshot {
  href: string;
  title: string;
  image: string | null;
  /** El texto de la página, con sus tablas y títulos, en el formato que ya leen `page.ts` y `dims.ts`. */
  markdown: string;
  links: PageLink[];
  /** Fotos del cuerpo de la página. Las que llevan a otra página son de otro equipo, y no van. */
  images?: string[];
}

export const COUNT_LINKS = "function () { return document.querySelectorAll('a[href]').length; }";

export const SNAPSHOT = String.raw`function (maxText, maxLinks) {
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|SVG|TEMPLATE|IFRAME)$/;
  var BLOCK = /^(P|DIV|LI|UL|OL|SECTION|ARTICLE|HEADER|FOOTER|MAIN|DL|DT|DD|TABLE|BR|FORM|NAV)$/;
  function flat(text) { return text.replace(/\s+/g, ' ').trim(); }
  function write(node, depth) {
    if (depth > 60) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    var tag = node.nodeName.toUpperCase();
    if (SKIP.test(tag)) return '';
    if (tag === 'TR') {
      var cells = Array.prototype.slice.call(node.children).map(function (cell) {
        return flat(inside(cell, depth + 1));
      });
      return '\n| ' + cells.join(' | ') + ' |';
    }
    var text = inside(node, depth + 1);
    if (tag === 'A' && node.href) return '[' + flat(text) + '](' + node.href + ') ';
    if (/^H[1-6]$/.test(tag)) return '\n# ' + flat(text) + '\n';
    return BLOCK.test(tag) ? '\n' + text + '\n' : text;
  }
  function inside(node, depth) {
    var text = '';
    for (var child = node.firstChild; child; child = child.nextSibling) text += write(child, depth);
    return text;
  }
  var links = Array.prototype.slice.call(document.querySelectorAll('a[href]'), 0, maxLinks);
  var image = document.querySelector('meta[property="og:image"]');
  var images = Array.prototype.slice.call(document.images).filter(function (img) {
    if (img.closest('header, nav, footer, aside')) return false;
    var link = img.closest('a[href]');
    if (link && !/\.(jpe?g|png|webp)([?#]|$)/i.test(link.href) && link.href.split('#')[0] !== location.href.split('#')[0]) return false;
    // Las que se cargan al bajar por la página todavía no tienen tamaño: decide su nombre.
    if (!img.naturalWidth) return /\.(jpe?g|png|webp)([?#]|$)/i.test(img.src) && !/logo|icon|flag|banner|sprite/i.test(img.src);
    return img.naturalWidth >= 300 && img.naturalHeight >= 300;
  }).map(function (img) {
    var link = img.closest('a[href]');
    return link && /\.(jpe?g|png|webp)([?#]|$)/i.test(link.href) ? link.href : img.currentSrc || img.src;
  });
  return {
    href: location.href,
    title: (document.title || '').slice(0, 400),
    image: image ? image.getAttribute('content') : null,
    markdown: document.body ? inside(document.body, 0).slice(0, maxText) : '',
    images: images.filter(function (src, i) { return src && images.indexOf(src) === i; }).slice(0, 12),
    links: links.map(function (a) {
      var row = a.closest('tr, li, article, [class*=card], [class*=item], [class*=row]');
      return {
        href: a.href,
        text: flat((a.textContent || '') + ' ' + (a.getAttribute('download') || '') + ' ' +
          (a.title || '')).slice(0, 200),
        near: row ? flat(inside(row, 0).replace(/\]\([^)]*\)/g, ' ').replace(/\[/g, ' ')).slice(0, 300) : ''
      };
    })
  };
}`;
