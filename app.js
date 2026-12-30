const sb = supabase.createClient(CONFIG.url, CONFIG.cle);
const $ = id => document.getElementById(id);
const PAGE = 15;
let plusAncienne = null;

const dire = t => { $("message").textContent = t; };

// textContent uniquement : le HTML des visiteurs n'est jamais interprété.
function el(balise, texte, classe) {
  const e = document.createElement(balise);
  if (texte) e.textContent = texte;
  if (classe) e.className = classe;
  return e;
}

function afficher(connecte) {
  $("entree").hidden = connecte;
  $("album").hidden = !connecte;
  if (!connecte) $("fil").replaceChildren();
}

// Bloque le bouton pendant l'envoi et affiche les erreurs.
function surEnvoi(form, action) {
  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const bouton = form.querySelector("button");
    bouton.disabled = true;
    dire("");
    try { await action(); }
    catch (e) { console.error(e); dire("Cela n’a pas fonctionné. Vérifiez votre connexion et réessayez."); }
    bouton.disabled = false;
  });
}

function ligne(c) {
  const p = el("p", "", "com");
  p.append(el("strong", c.pseudo + " "), el("span", c.texte));
  return p;
}

function carte(photo, lien) {
  const a = el("article");
  const img = el("img");
  img.src = lien || "";
  img.alt = "Photo publiée par " + photo.pseudo;
  img.loading = "lazy";
  const titre = el("p");
  titre.append(el("strong", photo.pseudo + " "), el("small", new Date(photo.cree_le).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })));
  const liste = el("div");
  const tri = (photo.commentaires || []).sort((x, y) => x.cree_le.localeCompare(y.cree_le));
  liste.append(...tri.map(ligne));

  const form = el("form");
  const pseudo = el("input");
  pseudo.placeholder = "Votre pseudo"; pseudo.maxLength = 30; pseudo.required = true;
  const texte = el("input");
  texte.placeholder = "Votre commentaire"; texte.maxLength = 500; texte.required = true;
  pseudo.setAttribute("aria-label", pseudo.placeholder);
  texte.setAttribute("aria-label", texte.placeholder);
  form.append(pseudo, texte, el("button", "Commenter"));
  surEnvoi(form, async () => {
    const c = { photo_id: photo.id, pseudo: pseudo.value.trim(), texte: texte.value.trim() };
    if (!c.pseudo || !c.texte) return dire("Écrivez un pseudo et un commentaire.");
    const { error } = await sb.from("commentaires").insert(c);
    if (error) throw error;
    liste.append(ligne(c));
    texte.value = "";
  });
  a.append(img, titre, el("p", photo.legende), liste, form);
  return a;
}

async function charger(depuisLeDebut) {
  let q = sb.from("photos").select("*, commentaires(*)").order("cree_le", { ascending: false }).limit(PAGE);
  if (!depuisLeDebut && plusAncienne) q = q.lt("cree_le", plusAncienne);
  const { data, error } = await q;
  if (error) return dire("Impossible de charger les photos. Touchez « Actualiser ».");
  let liens = [];
  if (data.length) {
    const r = await sb.storage.from("photos").createSignedUrls(data.map(p => p.chemin), 3600);
    if (r.error) return dire("Impossible d’afficher les images. Touchez « Actualiser ».");
    liens = r.data;
  }
  if (depuisLeDebut) $("fil").replaceChildren();
  data.forEach((p, i) => $("fil").append(carte(p, liens[i].signedUrl)));
  if (data.length) plusAncienne = data[data.length - 1].cree_le;
  $("plus").hidden = data.length < PAGE;
  if (depuisLeDebut && !data.length) $("fil").append(el("p", "Aucune photo pour le moment. Publiez la première !"));
}

// Redessine l'image (1600 px max) en JPEG, ce qui retire aussi la position GPS.
async function compresser(fichier) {
  const source = URL.createObjectURL(fichier);
  const img = new Image();
  img.src = source;
  await img.decode();
  const echelle = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const toile = document.createElement("canvas");
  toile.width = Math.round(img.naturalWidth * echelle);
  toile.height = Math.round(img.naturalHeight * echelle);
  const ctx = toile.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, toile.width, toile.height);
  ctx.drawImage(img, 0, 0, toile.width, toile.height);
  URL.revokeObjectURL(source);
  return new Promise((ok, ko) => toile.toBlob(b => b ? ok(b) : ko(new Error("compression")), "image/jpeg", 0.8));
}

surEnvoi($("entree"), async () => {
  const { error } = await sb.auth.signInWithPassword({ email: CONFIG.email, password: $("code").value });
  if (error) return dire(error.status === 400 ? "Code incorrect." : "Connexion impossible. Patientez un peu et réessayez.");
  $("code").value = "";
  afficher(true);
  await charger(true);
});

surEnvoi($("publier"), async () => {
  const pseudo = $("pseudo").value.trim();
  if (!pseudo) return dire("Écrivez un pseudo.");
  dire("Envoi en cours…");
  let image;
  try { image = await compresser($("fichier").files[0]); }
  catch { return dire("Image illisible. Essayez une photo JPEG ou PNG."); }
  const chemin = crypto.randomUUID() + ".jpg";
  const envoi = await sb.storage.from("photos").upload(chemin, image, { contentType: "image/jpeg" });
  if (envoi.error) throw envoi.error;
  const { error } = await sb.from("photos").insert({ pseudo, legende: $("texte").value.trim(), chemin });
  if (error) throw error;
  $("publier").reset();
  dire("Photo publiée.");
  await charger(true);
});

$("actualiser").onclick = () => { dire(""); charger(true); };
$("plus").onclick = () => charger(false);
$("sortir").onclick = async () => { await sb.auth.signOut({ scope: "local" }); afficher(false); };

sb.auth.getSession().then(({ data }) => {
  afficher(!!data.session);
  if (data.session) charger(true);
});
sb.auth.onAuthStateChange(evenement => { if (evenement === "SIGNED_OUT") afficher(false); });
