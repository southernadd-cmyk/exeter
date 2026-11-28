// Original pixel sprites. Shared by the hotbar, inventory and recipe book.
const sprites = {
  wood: `<path fill="#382c28" d="M4 8h22v7H4zm-2 9h22v7H2zm7 9h21v4H9z"/><path fill="#ae7e4e" d="M5 9h20v5H5zM3 18h20v5H3zm7 9h19v2H10z"/><path fill="#e0b67b" d="M5 9h20v1H5zM3 18h20v1H3zm7 9h19v1H10z"/><path fill="#775131" d="M8 12h9v1H8zm-3 9h11v1H5zm16-11h1v4h-1z"/><path fill="#c1cac8" d="M6 11h1v1H6zm15 9h1v1h-1z"/>`,
  metal: `<path fill="#192a34" d="m3 13 15-8 10 5v10l-9 8-16-5z"/><path fill="#6c8a99" d="m4 14 14-7 9 4-11 8z"/><path fill="#abbfc6" d="m4 14 12 5v6L4 22zm14-7 9 4-11 7-2-1 10-6-6-3z"/><path fill="#4c6576" d="m17 20 10-7v7l-10 7z"/><path fill="#cbaf78" d="m8 13 3-1 6 3-3 2zM6 19h3v2H6z"/>`,
  cloth: `<path fill="#4d4440" d="M5 7h20l3 4-3 17H4L2 22z"/><path fill="#c7c6ad" d="M6 8h18l3 4-3 14H5L3 22z"/><path fill="#eee5c8" d="M6 8h18v3H9L6 22H3z"/><path fill="#909c8e" d="M9 12h2L8 25H6zm4 8h11v2H13zm10-8h3l-2 12h-2z"/>`,
  plastic: `<path fill="#233a3e" d="M12 3h8v5l4 4v16H8V12l4-4z"/><path fill="#8fbaa9" d="M13 8h6l4 5v14H9V13z"/><path fill="#c7dfc5" d="M10 13h2v12h-2zm4-4h4v2h-4z"/><path fill="#4a817b" d="M9 17h14v5H9zm4-13h6v3h-6z"/><path fill="#d8d3a3" d="M11 18h10v3H11z"/>`,
  rope: `<path fill="#40352c" d="M8 6h16l5 5v13l-5 5H8l-5-5V11z"/><path fill="#b99358" d="M9 7h14l5 5v11l-5 5H9l-5-5V12z"/><path fill="#e0c48b" d="M9 8h14v2H9zm-4 5h2v9H5zm4 12h14v2H9z"/><path fill="#6e593f" d="M10 12h12l2 3v6l-3 3H11l-3-3v-6z"/><path fill="#c6a66c" d="M11 14h10l1 2v4l-2 2h-8l-2-2v-4z"/><path fill="#4c4438" d="M13 16h6v4h-6z"/>`,
  parts: `<path fill="#192a34" d="M12 4h8v5l3-2 5 5-3 3h5v7h-5l2 3-5 5-3-3v4h-7v-5l-3 2-5-5 3-3H2v-7h5l-2-3 5-5 2 3z"/><path fill="#869fa6" d="M13 5h6v6l5-2 3 3-4 4h6v5h-6l2 4-3 3-4-4v6h-5v-6l-4 2-3-3 4-4H3v-5h6l-2-4 3-3 3 4z"/><path fill="#cfb477" d="M12 12h9v9h-9z"/><path fill="#394e58" d="M14 14h5v5h-5z"/>`,
  fish: `<path fill="#223a44" d="m2 13 7 3 5-8h10l6 6v6l-6 6H14l-5-7-7 3z"/><path fill="#83b9c6" d="m10 17 5-7h8l6 5v4l-6 5h-8z"/><path fill="#cfddd0" d="m12 19 5 3h8l-2 2h-8z"/><path fill="#bc8a6b" d="m3 15 6 3-6 2zm14-8h5v3h-7zm1 17h4v3h-4z"/><path fill="#192b35" d="M24 14h2v2h-2z"/><path fill="#abcbd1" d="M15 13h5v2h-5z"/>`,
  meal: `<path fill="#24343c" d="M3 19h26v7H3z"/><path fill="#b9c4ba" d="M4 20h24v4H4z"/><path fill="#d9b277" d="M7 13h17l4 6-6 4H9l-5-5z"/><path fill="#95613d" d="m7 15 5-2 9 1 5 5-5 2H10z"/><path fill="#dec28e" d="M10 15h3v5h-3zm6 0h2v6h-2zm6 2h2v3h-2z"/><path fill="#acb99d" d="M13 3h2v4h-2zm5 3h2v4h-2z"/>`,
  water: `<path fill="#233c4b" d="M12 3h8v6l4 4v16H8V13l4-4z"/><path fill="#a8d1d4" d="M13 9h6l4 5v14H9V14z"/><path fill="#548fa5" d="M9 18h14v10H9z"/><path fill="#d6e8dc" d="M10 14h2v11h-2zm3-4h5v2h-5z"/><path fill="#bfb47b" d="M12 4h8v4h-8z"/>`,
  salvage: `<path fill="#322e2b" d="m5 26 14-22 3 2-14 22z"/><path fill="#b48c5b" d="m6 25 14-20 1 1-14 21z"/><path fill="#cdd6cc" d="M21 6h1v13h-1zm0 13h3v3h-1v3h-6v-4h2v2h2z"/><path fill="#b5aa79" d="M3 25h6v4H3z"/>`,
  rod: `<path fill="#322e2b" d="m5 26 14-22 3 2-14 22z"/><path fill="#bd9b64" d="m6 25 14-20 1 1-14 21z"/><path fill="#cdd6cc" d="M22 6h1v19h-1zm-4 19h8v1h-8z"/><path fill="#c16b50" d="M21 22h3v3h-3z"/><path fill="#718891" d="M8 19h5v5H8z"/>`,
  bag: `<path fill="#182a34" d="M10 3h12v7h5v19H5V10h5z"/><path fill="#a39464" d="M11 5h10v5h-3V8h-4v2h-3z"/><path fill="#879578" d="M6 11h20v17H6z"/><path fill="#b5be92" d="M7 12h18v3H7z"/><path fill="#566c60" d="M6 17h20v2H6zm3 3h14v6H9z"/><path fill="#c6b583" d="M14 15h4v6h-4z"/>`,
  bench: `<path fill="#2a3031" d="M2 12h28v6h-3v12h-5V18H10v12H5V18H2z"/><path fill="#b48e5e" d="M3 13h26v4H3zM6 18h3v11H6zm17 0h3v11h-3z"/><path fill="#d7b17a" d="M3 13h26v1H3z"/><path fill="#8b9fa2" d="M8 8h10v4H8zm12-4h4v8h-4z"/>`,
  crate: `<path fill="#392d2b" d="M3 5h26v24H3z"/><path fill="#a48154" d="M4 6h24v22H4z"/><path fill="#d2af76" d="M4 6h24v3H4zm0 19h24v3H4zm0-16h3v16H4zm21 0h3v16h-3z"/><path fill="#705335" d="M9 10h2v14H9zm6 0h2v14h-2zm6 0h2v14h-2z"/><path fill="#c3bdb0" d="M5 7h1v1H5zm21 19h1v1h-1z"/>`,
  net: `<path fill="#382f2b" d="M14 19h4v12h-4z"/><path fill="#c8b58b" d="M7 3h18v3h3v14h-3v3H7v-3H4V6h3z"/><path fill="#536f6c" d="M8 6h16v14H8z"/><path fill="#a7b6a2" d="M9 6h2v14H9zm6 0h2v14h-2zm6 0h2v14h-2zM8 9h16v2H8zm0 6h16v2H8z"/>`,
  filter: `<path fill="#253e46" d="M7 4h18v25H7z"/><path fill="#799f9a" d="M8 5h16v23H8z"/><path fill="#c0c8af" d="M8 5h16v4H8z"/><path fill="#4e6f76" d="M8 12h16v3H8zm0 8h16v3H8z"/><path fill="#c5ba8b" d="M20 23h8v3h-8z"/>`,
  stove: `<path fill="#20323d" d="M5 11h23v18H5zM23 2h5v11h-5z"/><path fill="#779299" d="M6 12h21v15H6zM24 3h3v9h-3z"/><path fill="#334c59" d="M8 15h12v9H8z"/><path fill="#d89d60" d="M10 20h2v-3h3v3h3v3h-8z"/><path fill="#c2c8bc" d="M7 12h18v2H7z"/>`,
  hull: `<path fill="#243a42" d="m2 11 14 3 14-3-3 14-11 6-11-6z"/><path fill="#7e9c9e" d="m3 12 13 4 13-4-3 12-10 5-10-5z"/><path fill="#b8c6bc" d="m4 13 12 5 12-5-1 3-11 5-11-5z"/><path fill="#526f7a" d="M9 19h2v6H9zm12 0h2v6h-2z"/>`,
  magnet: `<path fill="#24333c" d="M5 5h8v14h6V5h8v18l-6 6H11l-6-6z"/><path fill="#b66c53" d="M6 6h6v15h8V6h6v16l-5 6H11l-5-6z"/><path fill="#c0ccbf" d="M6 6h6v6H6zm14 0h6v6h-6z"/>`,
  shelter: `<path fill="#28393d" d="m1 12 15-10 15 10v5H3v13H1zm27 5h3v13h-3z"/><path fill="#c7bb8a" d="m3 12 13-8 13 8v3H3z"/><path fill="#8b9e8b" d="m16 5 12 8H16z"/><path fill="#9c7950" d="M3 15h2v15H3zm24 0h2v15h-2z"/>`,
  map: `<path fill="#1c303b" d="m3 5 8-3 10 3 8-3v25l-8 3-10-3-8 3z"/><path fill="#b2be9c" d="m4 6 7-2v22l-7 2zm8-2 8 3v21l-8-3zm9 3 7-3v22l-7 2z"/><path fill="#668c89" d="m6 12 8 2 3 9 2-1-3-10-10-2z"/><path fill="#836950" d="M22 10h3v5h-3zm-6 1h2v3h-2z"/>`,
  pause: `<path fill="#d8decf" d="M8 6h5v21H8zm11 0h5v21h-5z"/>`,
  home: `<path fill="#c4b283" d="m2 15 14-12 14 12-3 3-2-2v13H7V16l-2 2z"/><path fill="#4a6269" d="M13 19h6v10h-6z"/>`,
};
export const ITEM_HELP = {
  wood: "Recovered timber for repairs and construction.",
  metal: "Salvaged metal for tools, equipment and the workbench.",
  cloth: "Fabric for rope, filters and hull patches.",
  plastic: "Floating plastic for your water filter and drinking supplies.",
  rope: "Twisted fabric used to lash boat and mooring equipment together.",
  parts: "Machine parts recovered with the salvage magnet.",
  fish: "Cook with a little wood to make two filling meals.",
  meal: "Eat to restore 40 food.",
  water: "Drink to restore 45 water.",
};
export function sprite(name) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  e.setAttribute("viewBox", "0 0 32 32");
  e.setAttribute("aria-hidden", "true");
  e.setAttribute("class", "pixel-sprite");
  e.innerHTML = sprites[name] || sprites.bag;
  return e;
}
export function decorateSprites(root = document) {
  for (const e of root.querySelectorAll("[data-sprite]"))
    e.replaceChildren(sprite(e.dataset.sprite));
}
export const recipeSprite = (id) => ({ hook: "rod", patch: "hull" })[id] || id;
