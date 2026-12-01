# La régie — 30 téléphones + un écran géant

Un petit serveur qui tourne sur un portable. Les élèves scannent un QR code, leurs
téléphones deviennent pixels, lampes, manettes, buzzers. Le vidéoprojecteur affiche la
scène — et la console du prof pilote tout en direct.

**Zéro dépendance, zéro compte, zéro internet.** `node server.js` et c'est parti.

[![Open in Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/louskyfly/regie-lycee?quickstart=1)

```
node server.js
```

ou double-clic sur `start.bat`.

Le terminal affiche alors trois adresses :

| | |
|---|---|
| **Écran géant** | `http://<ip>:8080/` — à ouvrir sur le portable branché au vidéoprojecteur (F11 pour le plein écran) |
| **Téléphones** | `http://<ip>:8080/j` — c'est ce que contient le QR code |
| **Régie** | `http://<ip>:8080/regie?t=<jeton>` — la console de pilotage, jeton affiché au démarrage |

> Le jeton n'est qu'un garde-fou : sur le réseau, personne ne peut tomber sur la console
> par hasard. Depuis la machine elle-même, `/regie` s'ouvre sans jeton.

## Fabriquer un QR code

L'écran géant et la console l'affichent déjà. Pour l'imprimer ou le coller sur une porte :

```
http://<ip>:8080/qr.svg?u=http://<ip>:8080/j
```

## Le Wi-Fi, le seul point à préparer

Le réseau du lycée isole très souvent les appareils entre eux (et filtre le port 8080).
Le plus simple, et de loin :

- un **routeur dédié** (~30 €), 5 GHz, **sans internet**, sur lequel le portable est branché en Ethernet ;
- les téléphones rejoignent ce Wi-Fi, le QR code fait le reste ;
- rien ne sort de la salle.

Une trentaine d'appareils sur un point d'accès, c'est tranquille. Évite juste de les
laisser en 2,4 GHz tous ensemble.

## Les scènes livrées

| Scène | Ce que ça fait | Rôle par défaut |
|---|---|---|
| **Banc d'essai** | tous les téléphones flashent au même instant ; le rond de l'écran géant bat avec eux. Sert à vérifier la synchro avant une séance. | Lampe |
| **Lumière** | les téléphones sont des sources de couleur pilotées en direct (couleur fixe, arc-en-ciel, flash). C'est la couche visuelle réutilisable pour un spectacle. | Lampe |
| **Buzzer** | le premier qui appuie gagne ; son nom s'affiche en grand. C'est la preuve que les téléphones parlent à la régie. | Joueur |

## Écrire une scène

Un fichier dans `scenes/`, rien d'autre à déclarer.

```js
module.exports = {
  id: 'ma-scene',
  title: 'Ma scène',
  order: 10,
  defaultRole: 'player',        // rôle donné aux téléphones qui arrivent

  onEnter(ctx) {                // au lancement de la scène
    this.state = { question: 'Prêt ?' };
  },

  view(c) {                     // ce qu'affiche UN téléphone
    return { type: 'pad', title: 'Ma scène', text: this.state.question,
             buttons: [{ id: 'go', label: 'GO', tone: 'hot' }], big: true };
  },

  stage(ctx) {                  // ce qu'affiche l'écran géant
    return { type: 'buzzer', question: this.state.question, count: ctx.phones().length };
  },

  act(c, msg, ctx) {            // un téléphone a appuyé
    if (msg.type === 'press' && msg.target === 'go') {
      this.state.question = `${c.name} a appuyé`;
      ctx.push();               // on renvoie l'état à tout le monde
    }
  },

  controls() {                  // les réglages affichés dans la console
    return [{ type: 'button', id: 'reset', label: 'Réinitialiser', tone: 'primary' }];
  },

  cmd(id, value, ctx) {         // un réglage a bougé
    if (id === 'reset') { this.state = { question: 'Prêt ?' }; ctx.push(); }
  },
};
```

Les vues de téléphone disponibles : `idle`, `text`, `color` (plein écran), `flow`
(animation pilotée par l'horloge partagée), `pad` (boutons), `result` (grand chiffre).
Côté écran géant : `idle` (QR code), `wall` (mosaïque), `synchro`, `buzzer`, `text`.
Pour en ajouter une : un renderer dans `public/phone.js` ou `public/stage.js`.

Réglages (`controls`) : `range`, `text`, `colors`, `button`.

## Ce que le socle règle déjà

- **L'horloge partagée.** Chaque client mesure son décalage avec le serveur (NTP du pauvre,
  on garde l'aller-retour le plus court). Tout ce qui doit être synchrone s'appuie dessus :
  l'écran envoie une heure et des paramètres, chaque téléphone calcule sa propre image.
  On n'envoie jamais 30 flux vidéo — c'est ce qui rend le mur de pixels possible.
- **La reconnexion.** Wi-Fi qui hoquette, téléphone verrouillé, serveur relancé : le
  téléphone se réinscrit tout seul et retrouve son rôle et son numéro.
- **Le plein écran et le verrouillage d'écran** côté téléphone, dès qu'on appuie sur « Entrer ».
- **Les rôles et les places.** Chaque téléphone a un rôle et un numéro (`slot`), réattribuables
  depuis la console, avec un bouton « repérer » qui le fait clignoter.
- **Le temps réel** en Server-Sent Events + POST : une connexion par téléphone, aucun port
  exotique, ça traverse n'importe quel proxy.

## Obtenir un lien

Trois façons, selon l'usage.

### 1. En local — le mode de la soirée

`start.bat`, et le terminal affiche l'adresse du réseau (`http://192.168.x.x:8080`).
Les 30 téléphones restent sur le Wi-Fi de la salle : pas d'internet, quelques
millisecondes de latence, rien qui dépende du lycée. C'est le mode à utiliser le jour J.

### 2. GitHub Codespaces — un lien public en un clic

[![Open in Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/louskyfly/regie-lycee?quickstart=1)

Une machine démarre dans le cloud, le serveur se lance tout seul, GitHub ouvre le port
8080 en **public**. Le lien ressemble à `https://xxxxx-8080.app.github.dev` et fonctionne
depuis n'importe quel téléphone, même en 4G. Compte une trentaine de secondes au démarrage.
Le quota gratuit couvre largement une démonstration.

### 3. Render — une URL fixe

1. [render.com](https://render.com) → **New** → **Blueprint**
2. choisir le dépôt `regie-lycee`
3. **Deploy**

`render.yaml` fait le reste. Le plan gratuit s'endort après 15 minutes sans visite.

### Pourquoi pas GitHub Pages

Ce n'est pas un site statique : c'est un serveur (état partagé, flux temps réel vers
30 téléphones). Pages ne sait servir que des fichiers, il ne peut pas garder un processus
vivant. Le dépôt contient le code ; l'adresse publique vient de Codespaces ou de Render.

Quel que soit l'hébergeur, l'adresse du QR code est déduite de la requête (`Host`),
donc elle est toujours juste — en local comme derrière un proxy.

## Limites connues

- La **luminosité** ne se pilote pas depuis une page web : prévois un réglage manuel, ou un
  diffuseur (calque, plexi dépoli) devant les écrans pour souder le mur de pixels.
- Les **capteurs de mouvement et le micro** exigent HTTPS sur iPhone (`getUserMedia`,
  `DeviceMotion`). En HTTP simple sur l'IP locale, ils ne s'ouvriront pas. Deux options :
  tout construire sur le toucher (ce que fait déjà le socle), ou passer le serveur en HTTPS
  avec un certificat local (`mkcert`) — mais alors bonjour les écrans d'avertissement sur
  30 téléphones.
- La **batterie** : plein écran + Wi-Fi, compte 2 h. Une multiprise de 6 prises et trois
  câbles par tablée suffisent souvent.

## Et ensuite — la piste « instrument »

Le téléphone n'est pas un écran de plus. Il ne montre aucune information : il **éclaire** et
il **sonne**. Et il n'est pas dans les mains de celui qui performe, mais dans celles du
public. L'écran géant reste le seul écran de la salle — c'est ce qui évite de couper
l'attention en deux.

**Just Dance : la salle joue la lumière et le tempo.** Les danseurs font face à l'écran
comme d'habitude. Chaque téléphone du public est une source de couleur qui flashe sur le
temps, et joue une percussion : la salle devient la section rythmique. Le public tape le
tempo sur l'écran du téléphone (un seul bouton, rien à lire), et le score du danseur est
multiplié par l'énergie de la salle. Si la salle lâche le tempo, le danseur perd des points :
la dépendance marche dans les deux sens. À la fin, chacun lève son téléphone, un tap = un
vote, la salle devient une barre de couleur géante sur l'écran.

**Karaoké : la salle est le chœur.** Le chanteur a le micro et l'écran. Les téléphones sont
les chœurs : chacun s'allume quand c'est son tour et joue sa note (le « ooh », l'harmonie,
la réponse du camp d'en face). Réparti dans la salle, le chœur devient une vague. La
participation du public gonfle le score du chanteur ; une salle silencieuse le laisse seul.
L'applaudimètre, lui, tient à un seul micro sur le portable.

Les deux reposent sur ce que le socle sait déjà faire : l'horloge partagée pour le tempo,
et le broadcast pour allumer 30 téléphones au même instant.
