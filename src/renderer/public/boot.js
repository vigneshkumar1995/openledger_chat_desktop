/* Sets the saved theme before the first paint. A file, not inline, so the CSP needs no script exception. */
(function () {
  var theme = "dark";
  try {
    theme = localStorage.getItem("ethos:theme") || "dark";
  } catch (e) {}
  var dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.theme = theme;
})();
