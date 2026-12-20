(function () {
  try {
    var query = window.matchMedia("(prefers-color-scheme: dark)");

    function paintChrome(dark) {
      var meta = document.querySelector('meta[name="theme-color"]:not([media])');
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "theme-color");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", dark ? "#000000" : "#fbfbfb");
    }

    function sync() {
      var theme = localStorage.getItem("theme");
      var dark = theme === "dark" || (theme !== "light" && query.matches);
      document.documentElement.classList.toggle("dark", dark);
      paintChrome(dark);
      if (theme === "light" || theme === "dark") {
        document.documentElement.setAttribute("data-theme", theme);
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
    }

    sync();
    query.addEventListener("change", sync);

    var textSize = localStorage.getItem("text-size");
    if (textSize === "small" || textSize === "large") {
      document.documentElement.setAttribute("data-text-size", textSize);
    }
  } catch (error) {
    /* ignore private browsing */
  }
})();
