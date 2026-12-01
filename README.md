# La régie — 30 téléphones + un écran géant

**Le site : https://louskyfly.github.io/regie-lycee/**

Ouvrez cette adresse sur l'ordinateur branché au vidéoprojecteur : c'est l'écran géant,
et c'est lui qui tient la salle. Les élèves scannent le QR code affiché, leurs téléphones
deviennent pixels, lampes, manettes. La console permet de piloter en direct.

Aucune installation, aucun compte, aucun serveur : tout le monde passe par un relais
public et l'écran géant fait office de chef d'orchestre.

```
écran géant  ──relais public (MQTT)──  téléphones
   (le hub)                              (30 navigateurs)
```

## Les trois pages

| Adresse | Qui l'ouvre |
|---|---|
| `/` | l'ordinateur du vidéoprojecteur — l'écran géant, et le hub |
| `/join.html` | les téléphones (c'est ce que contient le QR code) |
| `/regie.html` | la console de pilotage, sur un deuxième écran ou un téléphone |

**L'écran géant doit être ouvert avant les téléphones** : c'est lui qui garde la salle.
Si personne ne l'a ouvert, les téléphones affichent « en attente ».

## Ce qu'il règle déjà

- **L'horloge partagée.** Chaque téléphone mesure son décalage avec l'écran géant.
  Tout ce qui doit être synchrone s'appuie dessus : on envoie une heure et des paramètres,
  chaque téléphone calcule sa propre image. On n'envoie jamais 30 flux vidéo — c'est ce
  qui rend un mur de pixels possible.
- **La reconnexion.** Wi-Fi qui hoquette, téléphone verrouillé : il se réinscrit tout seul.
- **Le plein écran et le verrouillage d'écran** dès qu'on appuie sur « Entrer ».
- **Les rôles et les places.** Chaque téléphone a un rôle et un numéro (`slot`),
  réattribuables depuis la console, avec un bouton « repérer » qui le fait clignoter.
- **Le QR code**, généré dans le navigateur (encodeur QR maison, sans dépendance).

## Les scènes livrées

| Scène | Ce que ça fait | Rôle |
|---|---|---|
| **Banc d'essai** | tous les téléphones flashent au même instant ; le rond de l'écran géant bat avec eux. Sert à vérifier la synchro avant une séance. | Lampe |
| **Lumière** | les téléphones sont des sources de couleur pilotées en direct (couleur fixe, arc-en-ciel, flash). | Lampe |
| **Buzzer** | le premier qui appuie gagne ; son nom s'affiche en grand. | Joueur |

## Écrire une scène

Un fichier dans `public/scenes/`, puis deux lignes dans `index.html` et dans `join.html` :

```html
<script src="scenes/ma-scene.js"></script>
```

Le fichier s'écrit avec une enveloppe qui le rend lisible des deux côtés (navigateur et Node) :

```js
(function (root, factory) {
  const scene = factory();
  if (typeof module === 'object' && module.exports) module.exports = scene;
  else (root.RegieScenes = root.RegieScenes || []).push(scene);
})(globalThis, () => ({

  id: 'ma-scene',
  title: 'Ma scène',
  order: 10,
  defaultRole: 'player',        // rôle donné aux téléphones qui arrivent

  onEnter(ctx) {                // au lancement : tout l'état vit ici
    this.state = { question: 'Prêt ?' };
  },

  view(c) {                     // ce qu'affiche UN téléphone (calculé sur le téléphone)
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
    if (id === 'reset') this.state = { question: 'Prêt ?' };
    ctx.push();
  },

}));
```

Vues de téléphone : `idle`, `text`, `color`, `flow` (animation pilotée par l'horloge),
`pad`, `result`. Côté écran géant : `idle`, `wall`, `synchro`, `buzzer`, `text`.
Réglages : `range`, `text`, `colors`, `button`.

## Le mode serveur (hors ligne)

Le site en ligne dépend d'internet (le relais public). Pour une salle sans réseau, le
dépôt contient aussi un petit serveur Node, sans aucune dépendance :

```
node server.js      (ou start.bat sous Windows)
```

Il affiche trois adresses (`http://<ip>:8080`, `/j`, `/regie?t=…`) et sert exactement les
mêmes pages, mais en local : le serveur remplace le relais, la latence tombe à quelques
millisecondes et rien ne sort de la salle. Le mode est deviné tout seul — si `/api/info`
répond, les pages utilisent le serveur ; sinon, le relais.

C'est le mode à préférer le jour d'une soirée : un routeur dédié sans internet, 5 GHz,
le portable branché en Ethernet, et les 30 téléphones dessus.

## Limites connues

- Le mode en ligne passe par un courtier MQTT public : environ 100 ms de latence, et si
  le relais tombe, tout s'arrête. Pour un score au centième de seconde, utilisez le mode
  serveur.
- La **luminosité** ne se pilote pas depuis une page web : un diffuseur (calque, plexi
  dépoli) devant les écrans soude le mur de pixels.
- Les **capteurs de mouvement et le micro** exigent HTTPS sur iPhone. Le site en ligne est
  en HTTPS, donc ils y fonctionnent ; en local sur `http://<ip>`, non.
- La **batterie** : plein écran + Wi-Fi, comptez 2 h.

## Et ensuite — la piste « instrument »

Le téléphone n'est pas un écran de plus. Il ne montre aucune information : il **éclaire** et
il **sonne**, et il est dans les mains du public, pas dans celles de celui qui performe.

**Just Dance : la salle joue la lumière et le tempo.** Les danseurs font face à l'écran.
Chaque téléphone flashe sur le temps ; le public tape le tempo (un seul bouton, rien à
lire) et le score du danseur est multiplié par l'énergie de la salle. À la fin, un tap =
un vote : les 30 téléphones s'allument en or et l'écran se remplit comme un thermomètre.

**Karaoké : la salle est le chœur.** Le chanteur a le micro et l'écran ; les téléphones sont
les pupitres lumineux d'une chorale — chacun s'allume quand c'est son tour, deux camps se
répondent, la lumière traverse la salle. Le score du chanteur est gonflé par la
participation. L'applaudimètre tient à un seul micro sur le portable.
