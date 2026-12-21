// What widget-csp.html proves: the page can't compile code, and why the widget
// said a condition was false. widget.spec.json reads both.
const { dataset } = document.documentElement;
try {
  new Function("");
  dataset.codeFromText = "allowed";
} catch (error) {
  dataset.codeFromText = error.name;
}
dataset.logged = "";
const { error } = console;
console.error = (...args) => {
  dataset.logged += `${args.join(" ")}\n`;
  error.apply(console, args);
};
