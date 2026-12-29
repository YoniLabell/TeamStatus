/* נטען לפני הציור הראשון, כדי שהמסך לא יהבהב. קובץ נפרד כי ה-CSP חוסם סקריפט מוטבע. */
(function () {
  var dark = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var choice = null;
    try {
      choice = localStorage.getItem("theme");
    } catch {
      /* אחסון חסום: לפי הגדרת המכשיר */
    }
    var isDark = choice === "dark" || (choice !== "light" && dark.matches);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isDark ? "#0b2b34" : "#0f4c5c";
    window.dispatchEvent(new Event("theme-applied"));
  }
  apply();
  dark.addEventListener("change", apply);
  window.addEventListener("storage", apply);
  window.addEventListener("theme-choice", apply);
})();
