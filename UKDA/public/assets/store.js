/* =========================================================
   UKDA — shared store JS (nav, cart, API, toast)
   ========================================================= */

const UKDA = (() => {
  "use strict";

  const CART_KEY = "ukda_cart_v1";

  /* ---- header fixes: full width, icon-only actions, clean search ----
     (CSS yahan se lagta hai taaki sirf store.js update karna pade) */
  (function injectHeaderCss() {
    if (document.getElementById("ukda-header-fix")) return;
    const st = document.createElement("style");
    st.id = "ukda-header-fix";
    st.textContent = `/* =========================================================
   HEADER FIX — full width · icon-only actions · clean search
   ========================================================= */
.site-top .page.topnav-inner {
  max-width: none;
  width: 100%;
  padding-left: 28px;
  padding-right: 28px;
}
@media (max-width: 760px) {
  .site-top .page.topnav-inner { padding-left: 16px; padding-right: 16px; }
}

/* icon-only actions (no pill borders) */
.topnav-actions { gap: 4px; }
.topnav .nav-icon,
.topnav .cart-btn {
  border: 0;
  background: transparent;
  color: inherit;
  height: 40px;
  min-width: 40px;
  padding: 0 10px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: .8rem;
  font-weight: 650;
  transition: background .2s;
}
.topnav .nav-icon:hover,
.topnav .cart-btn:hover { background: rgba(0, 0, 0, .06); opacity: 1; }
.topnav .nav-icon svg,
.topnav .cart-btn svg { width: 20px; height: 20px; }
.topnav .nav-icon.signed-in { background: rgba(0, 0, 0, .06); color: #111; }

/* count badges sit on the icon */
.topnav .wish-count,
.topnav .cart-count {
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: #111;
  color: #fff;
  font-size: .6rem;
  font-weight: 800;
  display: inline-grid;
  place-items: center;
}

/* home: transparent header keeps white icons */
body.home .topnav .nav-icon,
body.home .topnav .cart-btn { background: transparent; color: #fff; }
body.home .topnav .nav-icon:hover,
body.home .topnav .cart-btn:hover { background: rgba(255, 255, 255, .18); }
body.home .topnav .wish-count,
body.home .topnav .cart-count { background: #fff; color: #111; }
body.home .topnav.scrolled .nav-icon,
body.home .topnav.scrolled .cart-btn { color: #111; background: transparent; }
body.home .topnav.scrolled .nav-icon:hover,
body.home .topnav.scrolled .cart-btn:hover { background: rgba(0, 0, 0, .06); }
body.home .topnav.scrolled .wish-count,
body.home .topnav.scrolled .cart-count { background: #111; color: #fff; }

/* search box: no square focus ring, whole pill highlights instead */
.nav-search input,
.nav-search input:focus,
.nav-search input:focus-visible {
  outline: none !important;
  box-shadow: none !important;
  -webkit-appearance: none;
  appearance: none;
  background: transparent !important;
  border: 0;
}
.nav-search:focus-within { border-color: #111; }
body.home .topnav .nav-search:focus-within { border-color: #fff; background: rgba(0, 0, 0, .25); }
body.home .topnav.scrolled .nav-search:focus-within { border-color: #111; background: #fff; }
.nav-search input::-webkit-search-cancel-button { -webkit-appearance: none; }`;
    document.head.appendChild(st);
  })();


  /* ---------------- helpers ---------------- */
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

  function toast(msg, type) {
    let el = document.querySelector(".toast");
    if (el) el.remove();
    el = document.createElement("div");
    el.className = "toast " + (type || "success");
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 300);
    }, 2400);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || "Something went wrong");
    }
    return data;
  }

  /* ---------------- cart ---------------- */
  function readCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

  function writeCart(items) {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
    paintCartCount();
  }

  const cart = {
    items: readCart,
    add(item) {
      const items = readCart();
      const found = items.find(i => i.slug === item.slug && i.size === item.size);
      if (found) found.qty = Math.min(10, found.qty + (item.qty || 1));
      else items.push({ ...item, qty: Math.min(10, item.qty || 1) });
      writeCart(items);
    },
    setQty(slug, size, qty) {
      const items = readCart();
      const it = items.find(i => i.slug === slug && i.size === size);
      if (!it) return;
      it.qty = Math.max(1, Math.min(10, qty));
      writeCart(items);
    },
    remove(slug, size) {
      writeCart(readCart().filter(i => !(i.slug === slug && i.size === size)));
    },
    clear() {
      writeCart([]);
    },
    count() {
      return readCart().reduce((s, i) => s + i.qty, 0);
    },
    subtotal() {
      return readCart().reduce((s, i) => s + i.price * i.qty, 0);
    }
  };

  function paintCartCount() {
    const n = cart.count();
    document.querySelectorAll("[data-cart-count]").forEach(el => {
      el.textContent = n;
      el.dataset.empty = n === 0 ? "true" : "false";
    });
  }

  /* ---------------- wishlist ---------------- */
  const WISH_KEY = "ukda_wishlist_v1";

  function readWish() {
    try {
      const raw = JSON.parse(localStorage.getItem(WISH_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }

  const wishlist = {
    items: readWish,
    has(slug) { return readWish().includes(slug); },
    toggle(slug) {
      const list = readWish();
      const i = list.indexOf(slug);
      if (i === -1) list.push(slug); else list.splice(i, 1);
      localStorage.setItem(WISH_KEY, JSON.stringify(list));
      paintWishCount();
      return i === -1;
    },
    count() { return readWish().length; }
  };

  function paintWishCount() {
    const n = wishlist.count();
    document.querySelectorAll("[data-wish-count]").forEach(el => {
      el.textContent = n;
      el.dataset.empty = n === 0 ? "true" : "false";
    });
  }

  /* heart button inside a product card (click -> wishlist, not navigation) */
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-wish]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const slug = btn.getAttribute("data-wish");
    const added = wishlist.toggle(slug);
    btn.classList.toggle("on", added);
    btn.setAttribute("aria-pressed", added ? "true" : "false");
    toast(added ? "Added to wishlist" : "Removed from wishlist", added ? "success" : "info");
  });

  /* ---------------- signed-in user in the header ---------------- */
  const USER_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.6 20.4a7.4 7.4 0 0 1 14.8 0"/></svg>';

  function paintAccount() {
    let user = null;
    try { user = JSON.parse(localStorage.getItem("ukda_user") || "null"); } catch (e) {}
    const text = user && user.name ? user.name.split(" ")[0] : "Sign in";
    document.querySelectorAll("[data-account-link]").forEach(el => {
      // icon HTML se nahi, yahan se lagta hai — isliye sirf store.js update karna padta hai
      if (!el.querySelector("[data-account-label]")) {
        el.innerHTML = USER_ICON + '<span data-account-label></span>';
      }
      el.querySelector("[data-account-label]").textContent = text;
      el.classList.toggle("signed-in", !!(user && user.name));
    });
  }

  /* ---------------- product card ---------------- */
  function discount(p) {
    if (!p.mrp || p.mrp <= p.price) return 0;
    return Math.round(((p.mrp - p.price) / p.mrp) * 100);
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function productCard(p) {
    const off = discount(p);
    const out = p.stock <= 0;
    const tag = p.session || p.type;
    return `
      <a class="pcard" href="product.html?slug=${encodeURIComponent(p.slug)}">
        <div class="pcard-img">
          <img src="${p.image}" alt="${escapeHtml(p.name)}" loading="lazy">
          ${p.badge ? `<span class="pcard-badge">${escapeHtml(p.badge)}</span>` : ""}
          <button class="pcard-wish" type="button" data-wish="${escapeHtml(p.slug)}" aria-label="Add to wishlist" aria-pressed="false">♥</button>
          ${out ? `<span class="pcard-out">Out of stock</span>` : ""}
        </div>
        <div class="pcard-body">
          <span class="pcard-cat">${escapeHtml(tag || p.type)}</span>
          <span class="pcard-name">${escapeHtml(p.name)}</span>
          ${p.rating ? `<span class="pcard-rating">★ ${p.rating} <small>(${p.reviews || 0})</small></span>` : ""}
          <span class="pcard-price">
            <b>${money(p.price)}</b>
            ${p.mrp > p.price ? `<s>${money(p.mrp)}</s>` : ""}
            ${off ? `<em>${off}% off</em>` : ""}
          </span>
        </div>
      </a>`;
  }

  /* ---------------- navigation (Women / Men mega menu) ---------------- */
  const SESSIONS = ["Men", "Ladies", "Kids"];
  const WEARS = ["Upper", "Lower", "Full"];
  const WEAR_LABEL = { Upper: "Upper wear", Lower: "Lower wear", Full: "Full wear" };

  function buildNav() {
    const nav = document.querySelector("[data-nav]");
    if (!nav) return;

    nav.innerHTML = SESSIONS.map(s => `
        <div class="nav-item">
          <a href="collections.html?session=${s}">${s}</a>
          <div class="mega mega-sm">
            ${WEARS.map(w => `<a href="collections.html?session=${s}&wear=${w}">${WEAR_LABEL[w]}</a>`).join("")}
          </div>
        </div>`).join("");

    // keyboard / touch: click on the gender link toggles the menu on small screens
    nav.querySelectorAll(".nav-item > a").forEach(link => {
      link.addEventListener("click", (e) => {
        if (window.matchMedia("(hover: none)").matches && !link.parentElement.classList.contains("open")) {
          e.preventDefault();
          link.parentElement.classList.add("open");
        }
      });
    });
  }


  /* ---------------- footer (shared) ---------------- */
  function buildFooter() {
    const el = document.querySelector("[data-footer]");
    if (!el) return;

    el.innerHTML = `
      <div class="page">
        <div class="footer-grid">
          <div>
            <a class="wordmark" href="index.html" style="display:inline-block;margin-bottom:10px">UKDA</a>
            <p>Everyday clothing and cultural wear, made in India and shipped across the country.</p>
            <p style="margin-top:10px;font-size:.78rem;color:var(--muted-2)">UKDA · Delhi NCR, India</p>
          </div>
          <div>
            <h4>Shop</h4>
            <ul>
              <li><a href="collections.html?session=Men">Men</a></li>
              <li><a href="collections.html?session=Ladies">Ladies</a></li>
              <li><a href="collections.html?session=Kids">Kids</a></li>
              <li><a href="shop.html">All products</a></li>
            </ul>
          </div>
          <div>
            <h4>Help</h4>
            <ul>
              <li><a href="track.html">Track your order</a></li>
              <li><a href="shipping.html">Shipping &amp; returns</a></li>
              <li><a href="faq.html">FAQ</a></li>
              <li><a href="contact.html">Contact us</a></li>
            </ul>
          </div>
          <div>
            <h4>Company</h4>
            <ul>
              <li><a href="about.html">About UKDA</a></li>
              <li><a href="privacy.html">Privacy policy</a></li>
              <li><a href="admin.html">Admin</a></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>© <span id="footYear">2026</span> UKDA. All rights reserved.</span>
          <span class="build-stamp">v1.2 · 27 Dec 2026</span>
        </div>
      </div>`;

    const y = document.getElementById("footYear");
    if (y) y.textContent = new Date().getFullYear();
  }

  /* ---------------- page chrome ---------------- */
  /* ---------------- reveal on scroll (smooth) ---------------- */
  function initReveal() {
    if (!("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const els = document.querySelectorAll(
      ".section, .newsletter, .lookbook, .stepper, .collect-head, .page-title, .contact-grid, .faq"
    );
    if (!els.length) return;

    els.forEach(el => el.classList.add("reveal"));

    const io = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 });

    els.forEach(el => io.observe(el));
  }


  /* ---------------- header search suggestions ---------------- */
  let _searchCache = null;
  async function searchProducts() {
    if (_searchCache) return _searchCache;
    try {
      const d = await api("/api/products");
      _searchCache = d.products || [];
    } catch (e) { _searchCache = []; }
    return _searchCache;
  }

  function initSearchSuggest() {
    const form = document.querySelector(".nav-search");
    if (!form) return;
    const input = form.querySelector("input");
    if (!input) return;

    const box = document.createElement("div");
    box.className = "search-suggest";
    form.appendChild(box);

    const hide = () => { box.classList.remove("open"); box.innerHTML = ""; };

    input.addEventListener("input", async () => {
      const q = input.value.trim().toLowerCase();
      if (q.length < 2) return hide();
      const list = await searchProducts();
      const hits = list.filter(p => (p.name + " " + p.type + " " + p.session).toLowerCase().includes(q)).slice(0, 6);
      if (!hits.length) {
        box.innerHTML = `<div class="ss-empty">No match for “${escapeHtml(input.value.trim())}”</div>`;
        box.classList.add("open");
        return;
      }
      box.innerHTML = hits.map(p => `
        <a class="ss-row" href="product.html?slug=${encodeURIComponent(p.slug)}">
          <img src="${p.image}" alt="">
          <span><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.type)} · ${money(p.price)}</small></span>
        </a>`).join("");
      box.classList.add("open");
    });

    input.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
    document.addEventListener("click", (e) => { if (!form.contains(e.target)) hide(); });
    form.addEventListener("submit", hide);
  }

  /* ---------------- mobile bottom nav ---------------- */
  function buildBottomNav() {
    if (document.querySelector(".bottom-nav")) return;
    const page = (location.pathname.split("/").pop() || "index.html");
    const item = (href, label, icon) => `
      <a class="bn-item ${page === href ? "active" : ""}" href="${href}">
        ${icon}<span>${label}</span>
      </a>`;
    const home = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/></svg>';
    const shop = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 8h16l-1.2 11a1 1 0 0 1-1 .9H6.2a1 1 0 0 1-1-.9z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>';
    const heart = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.9c0 5.4-7.5 10-7.5 10z"/></svg>';
    const bag = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 8h14l-1.1 11.2a1 1 0 0 1-1 .8H7.1a1 1 0 0 1-1-.8L5 8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>';
    const nav = document.createElement("nav");
    nav.className = "bottom-nav";
    nav.setAttribute("aria-label", "Quick navigation");
    nav.innerHTML =
      item("index.html", "Home", home) +
      item("shop.html", "Shop", shop) +
      item("wishlist.html", "Wishlist", heart) +
      item("cart.html", "Bag", bag);
    document.body.appendChild(nav);
  }

  function initChrome() {
    paintCartCount();
    paintWishCount();
    paintAccount();
    buildNav();
    buildFooter();
    initReveal();
    initSearchSuggest();
    buildBottomNav();

    const nav = document.querySelector(".topnav");
    if (nav) {
      const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 8);
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }

  }

  document.addEventListener("DOMContentLoaded", initChrome);

  return { money, toast, api, cart, wishlist, productCard, discount, escapeHtml, paintCartCount, paintWishCount, paintAccount, SESSIONS, WEARS, WEAR_LABEL };
})();

