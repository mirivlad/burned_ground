/**
 * Небольшие векторные пиктограммы снарядов. Они не зависят от шрифта и
 * одинаково читаются в магазине, инвентаре и выбранном оружии.
 */
(function initWeaponPresentation(root) {
  const shapes = {
    missile: '<path d="M8 31 29 10l9 1-1 9L16 41l-5-5 4-7-7 2Z"/><path d="m28 11 9 9" class="detail"/>',
    rocket: '<path d="M10 36 29 8l10 2 1 10-28 19Z"/><path d="m12 37-6 6m8-3-5 5" class="detail"/>',
    heavy_rocket: '<path d="M7 35 27 7l13 3 1 13L19 41l-6-6 5-8-11 2Z"/><circle cx="31" cy="17" r="3" class="detail"/>',
    nuclear: '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="5" class="detail"/><path d="m24 7 6 12H18Zm15 26-13-1 6-11Zm-30 0 7-12 6 11Z" class="detail"/>',
    skull: '<path d="M12 25c0-11 6-17 12-17s12 6 12 17c0 5-2 8-5 10v5H17v-5c-3-2-5-5-5-10Z"/><circle cx="19" cy="23" r="3" class="cut"/><circle cx="29" cy="23" r="3" class="cut"/><path d="M20 33h8m-5-5h2" class="detail"/>',
    roller: '<circle cx="24" cy="25" r="15"/><circle cx="24" cy="25" r="7" class="detail"/><path d="M4 40h40" class="detail"/>',
    hopper: '<path d="M9 34h30L29 13H19Z"/><path d="m17 13 7-7 7 7M8 40h32" class="detail"/>',
    cluster: '<circle cx="17" cy="25" r="9"/><circle cx="30" cy="18" r="9"/><circle cx="31" cy="32" r="9"/>',
    mirv: '<path d="m24 5 5 12-5 7-5-7Z"/><path d="m24 24-12 14m12-14 12 14" class="detail"/><circle cx="11" cy="39" r="4"/><circle cx="24" cy="39" r="4"/><circle cx="37" cy="39" r="4"/>',
    flame: '<path d="M25 5c5 9 13 13 13 24a14 14 0 0 1-28 0c0-8 5-14 12-20-1 7 4 8 3-4Z"/><path d="M24 22c3 4 5 6 5 10a5 5 0 0 1-10 0c0-3 2-6 4-9" class="detail"/>',
    drill: '<path d="m9 13 26 26 6-6L15 7Z"/><path d="m8 8 7 7m-10 2 8 8m-2 7 8 8" class="detail"/>',
    charge: '<path d="M10 30h28l-4 10H14Z"/><path d="M24 5v18m-8-10 8 10 8-10" class="detail"/>',
    dirt: '<path d="M8 33c3-16 10-23 16-23s13 7 16 23Z"/><circle cx="14" cy="36" r="4"/><circle cx="34" cy="36" r="4"/>',
    tracer: '<path d="M6 37 39 8"/><circle cx="39" cy="8" r="4"/><path d="M10 42 42 10" class="detail"/>'
  };

  function weaponIconSvg(icon) {
    const shape = shapes[icon] || shapes.missile;
    return `<svg class="weapon-icon-svg" viewBox="0 0 48 48" role="img" aria-label="${icon || 'снаряд'}"><g>${shape}</g></svg>`;
  }

  const api = { weaponIconSvg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WeaponPresentation = api;
})(typeof window !== 'undefined' ? window : globalThis);
