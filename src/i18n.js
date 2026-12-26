// Texts in English, German and French. The language follows the browser's preferred languages; English otherwise.
const T = {
  en: {
    title: "Sailing", menu: "Main menu", leaveTitle: "Leave the race?", leaveText: "The current race will be lost.", stay: "Keep sailing", leaveYes: "Leave",
    intro: 'Sail north, round the north island through the channel, and race back to the harbour.',
    players: 'Players', cpus: 'Computer captains', setSail: 'Set sail', finish: 'Finish!', again: 'Sail again', cpu: 'CPU',
    wholeLake: 'Whole lake', sound: 'Sound',
    colors: ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange'],
    from: { N: 'from the north', NO: 'from the north-east', O: 'from the east', SO: 'from the south-east', S: 'from the south', SW: 'from the south-west', W: 'from the west', NW: 'from the north-west' },
    lull: 'Lull', lullText: 'Not a breath of wind. Nobody sails.',
    holds: 'The wind holds', holdsText: (from, strong) => `Still ${from}${strong ? ', strong' : ''}`,
    turns: 'The wind turns', strongWind: 'Strong wind!', nowText: (from, strong) => `Now ${from}${strong ? ': double distance' : ''}`,
    aground: n => `${n} runs aground!`, agroundText: 'No way to sail. Back to the harbour.',
    becalmed: n => `${n} is becalmed`, becalmedText: (o, n) => `${o} is right upwind and steals the wind. ${n} skips this turn.`,
    choosing: n => `${n} is choosing a course…`,
    pickHome: n => `${n}: pick a square. Land exactly on a red buoy in the harbour!`,
    pickChannel: n => `${n}: pick a square. Head for the channel in the north.`,
    channel: n => `${n} is through the channel!`, channelText: 'Now race home to the red buoys.',
    home: n => `${n} is home!`, place: k => `Place ${k}`,
  },
  de: {
    title: "Segler ahoi!", menu: "Hauptmenü", leaveTitle: "Regatta verlassen?", leaveText: "Die laufende Regatta geht verloren.", stay: "Weitersegeln", leaveYes: "Verlassen",
    intro: 'Segle nach Norden, umrunde die Nordinsel durch die Durchfahrt und segle zurück in den Hafen.',
    players: 'Spieler', cpus: 'Computer-Kapitäne', setSail: 'Leinen los', finish: 'Ziel!', again: 'Noch eine Regatta', cpu: 'CPU',
    wholeLake: 'Ganzer See', sound: 'Ton',
    colors: ['Rot', 'Blau', 'Gelb', 'Grün', 'Lila', 'Orange'],
    from: { N: 'aus Norden', NO: 'aus Nordost', O: 'aus Osten', SO: 'aus Südost', S: 'aus Süden', SW: 'aus Südwest', W: 'aus Westen', NW: 'aus Nordwest' },
    lull: 'Flaute', lullText: 'Kein Lüftchen. Niemand segelt.',
    holds: 'Der Wind bleibt', holdsText: (from, strong) => `Weiter ${from}${strong ? ', stark' : ''}`,
    turns: 'Der Wind dreht', strongWind: 'Starker Wind!', nowText: (from, strong) => `Jetzt ${from}${strong ? ': doppelte Strecke' : ''}`,
    aground: n => `${n} läuft auf Grund!`, agroundText: 'Kein Weg frei. Zurück in den Hafen.',
    becalmed: n => `${n} liegt in der Abdeckung`, becalmedText: (o, n) => `${o} liegt direkt in Luv und nimmt den Wind. ${n} setzt aus.`,
    choosing: n => `${n} wählt einen Kurs…`,
    pickHome: n => `${n}: Wähle ein Feld. Lande genau auf einer roten Boje im Hafen!`,
    pickChannel: n => `${n}: Wähle ein Feld. Ziel ist die Durchfahrt im Norden.`,
    channel: n => `${n} ist durch die Durchfahrt!`, channelText: 'Jetzt zurück zu den roten Bojen.',
    home: n => `${n} ist im Ziel!`, place: k => `Platz ${k}`,
  },
  fr: {
    title: "Ohé, marins !", menu: "Menu principal", leaveTitle: "Quitter la régate ?", leaveText: "La régate en cours sera perdue.", stay: "Continuer", leaveYes: "Quitter",
    intro: "Mets le cap au nord, contourne l'île du nord par le chenal et reviens au port.",
    players: 'Joueurs', cpus: "Capitaines de l'ordinateur", setSail: 'Larguez les amarres', finish: 'Arrivée !', again: 'Nouvelle régate', cpu: 'IA',
    wholeLake: 'Tout le lac', sound: 'Son',
    colors: ['Rouge', 'Bleu', 'Jaune', 'Vert', 'Violet', 'Orange'],
    from: { N: 'du nord', NO: 'du nord-est', O: "de l'est", SO: 'du sud-est', S: 'du sud', SW: 'du sud-ouest', W: "de l'ouest", NW: 'du nord-ouest' },
    lull: 'Calme plat', lullText: 'Pas un souffle. Personne ne navigue.',
    holds: 'Le vent tient', holdsText: (from, strong) => `Toujours ${from}${strong ? ', fort' : ''}`,
    turns: 'Le vent tourne', strongWind: 'Vent fort !', nowText: (from, strong) => `Maintenant ${from}${strong ? ' : distance doublée' : ''}`,
    aground: n => `${n} s'échoue !`, agroundText: 'Aucune route possible. Retour au port.',
    becalmed: n => `${n} est déventé`, becalmedText: (o, n) => `${o} est juste au vent et lui prend le vent. ${n} passe son tour.`,
    choosing: n => `${n} choisit son cap…`,
    pickHome: n => `${n} : choisis une case. Arrive pile sur une bouée rouge du port !`,
    pickChannel: n => `${n} : choisis une case. Cap sur le chenal au nord.`,
    channel: n => `${n} a passé le chenal !`, channelText: 'Maintenant, retour aux bouées rouges.',
    home: n => `${n} est arrivé !`, place: k => `Place ${k}`,
  },
};

export const lang = (navigator.languages || [navigator.language]).map(l => l.slice(0, 2).toLowerCase()).find(l => T[l]) || 'en';
export const t = T[lang];

/** Fills elements marked data-t="key" (text) or data-t-title="key" (tooltip). */
export function translatePage() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t[el.dataset.t]; });
  document.querySelectorAll('[data-t-title]').forEach(el => { el.title = t[el.dataset.tTitle]; });
}
