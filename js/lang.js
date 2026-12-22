// Two languages. t("English", "മലയാളം") gives the text in the chosen one.
const KEY = "auto-koottam-lang";
let lang = "ml";
try { lang = localStorage.getItem(KEY) || "ml"; } catch (e) { /* storage blocked */ }
const q = new URLSearchParams(location.search).get("lang");
if (q === "en" || q === "ml") lang = q;
export const getLang = () => lang;
export const t = (en, ml) => (lang === "ml" && ml ? ml : en);
export function setLang(l) { lang = l; try { localStorage.setItem(KEY, l); } catch (e) { /* ignore */ } paint(); }
// Fixed text in index.html carries both languages: <b data-en="Name" data-ml="പേര്">.
export function paint(root = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll("[data-en]").forEach((el) => { el.textContent = t(el.dataset.en, el.dataset.ml); });
}

// Messages that come from the server in English.
const SERVER = {
  "Wrong code": "കോഡ് തെറ്റാണ്",
  "Too many wrong codes. Wait 10 minutes.": "പല തവണ തെറ്റായ കോഡ് നൽകി. 10 മിനിറ്റ് കാത്തിരിക്കുക.",
  "Enter your name": "പേര് എഴുതുക",
  "Use format KL-53 A 1021": "KL-53 A 1021 എന്ന രീതിയിൽ എഴുതുക",
  "Choose a stand": "സ്റ്റാൻഡ് തിരഞ്ഞെടുക്കുക",
  "This stand has no location yet. The committee sets it first.": "ഈ സ്റ്റാൻഡിന്റെ സ്ഥാനം കമ്മിറ്റി ആദ്യം നൽകണം.",
  "This auto number is already used with another name": "ഈ വണ്ടി നമ്പർ മറ്റൊരു പേരിൽ ചേർത്തിട്ടുണ്ട്",
  "Switch duty OFF before you change the stand": "സ്റ്റാൻഡ് മാറ്റാൻ ആദ്യം ഡ്യൂട്ടി ഓഫ് ചെയ്യുക",
  "You already have a ride": "നിങ്ങൾക്ക് ഇപ്പോൾ ഒരു യാത്രയുണ്ട്",
  "Choose a place within 60 km": "60 കി.മീ. ഉള്ളിലുള്ള സ്ഥലം തിരഞ്ഞെടുക്കുക",
  "This stand is too far from your pickup. Choose a nearer stand.": "ഈ സ്റ്റാൻഡ് ദൂരെയാണ്. അടുത്തുള്ള സ്റ്റാൻഡ് തിരഞ്ഞെടുക്കുക.",
  "No ride": "യാത്രയില്ല", "Not possible now": "ഇപ്പോൾ കഴിയില്ല", "Too much data": "വിവരം കൂടുതലാണ്",
  "Wait for committee approval": "കമ്മിറ്റിയുടെ അനുമതിക്കായി കാത്തിരിക്കുക",
  "Finish the ride first": "ആദ്യം യാത്ര പൂർത്തിയാക്കുക",
  "Blocked by the committee": "കമ്മിറ്റി തടഞ്ഞിരിക്കുന്നു",
  "Location is needed to join the queue": "ക്യൂവിൽ ചേരാൻ ലൊക്കേഷൻ വേണം",
  "This request has gone to the next driver": "ഈ യാത്ര അടുത്ത ഡ്രൈവർക്ക് പോയി",
  "This UPI ID is not right. Example: name@okaxis": "UPI ID ശരിയല്ല. ഉദാഹരണം: name@okaxis",
  "Add your UPI ID first": "ആദ്യം UPI ID ചേർക്കുക",
  "Vote is closed": "വോട്ടിംഗ് അവസാനിച്ചു", "Bad location": "സ്ഥാനം ശരിയല്ല",
  "This driver is on a ride. Try after it ends.": "ഈ ഡ്രൈവർ യാത്രയിലാണ്. അതു കഴിഞ്ഞ് ശ്രമിക്കുക.",
  "Fee must be 0 to 2000": "ഫീസ് 0 മുതൽ 2000 വരെ ആയിരിക്കണം",
};
export function serverText(m) {
  const far = /^You are (\d+) m from the stand/.exec(m || "");
  if (far) return t(m, `നിങ്ങൾ സ്റ്റാൻഡിൽ നിന്ന് ${far[1]} മീറ്റർ അകലെയാണ്. അടുത്തു വരിക.`);
  return t(m, SERVER[m]);
}
