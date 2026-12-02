/* Astuces affichées dans l'application de bureau (accueil, Compte, guide). Chaque astuce décrit une fonction qui existe
   vraiment ; une seule source pour tout (window.UCA_TIPS). */
(function (root) {
"use strict";
const TIPS = [
  "Appuie sur F1 à tout moment pour ouvrir le guide d'utilisation.",
  "Ctrl + 1 à 5 : passe directement à Accueil, Études, Agenda, Lieux ou Compte.",
  "Les notes récentes sont colorées : orange si elles datent de moins de 2 jours, jaune de moins de 4 jours.",
  "Dans l'agenda, un cours annulé, déplacé ou dont la salle change est signalé pendant 7 jours, et tu reçois une notification.",
  "Ouvre « Notes » et utilise le simulateur d'objectif : il calcule la note à viser pour atteindre 10 dans une matière, une UE ou en moyenne générale.",
  "Exporte ton emploi du temps en .ics pour l'ajouter à Google Agenda, Outlook ou ton téléphone.",
  "Le bouton « Devoirs » garde tes tâches liées aux matières. Les examens de l'emploi du temps s'y ajoutent tout seuls, avec un rappel la veille à 18 h.",
  "Six designs au choix (Animé, Professionnel, Carnet, Lumen, Studio, Quai), avec exactement les mêmes fonctions : change dans Préférences.",
  "Les notes Moodle sont détectées à chaque synchronisation : tu valides ou refuses chaque nouvelle note avant qu'elle compte dans ta moyenne.",
  "« Se déconnecter » te laisse garder tes données ou tout supprimer. Pense à tout supprimer sur un ordinateur partagé (salle de TP, bibliothèque).",
  "Tes données (emploi du temps, notes, absences) restent dans un fichier de cet ordinateur : elles ne sont envoyées à aucun serveur du projet.",
  "Si la synchronisation dit « session expirée », clique sur « Me connecter » : la fenêtre de l'ENT s'ouvre, comme la première fois.",
  "Tu peux ajouter plusieurs comptes dans Compte → Comptes. Chacun garde son emploi du temps et ses notes à part.",
  "Le menu Lieux donne les horaires des restaurants universitaires et des bibliothèques, avec l'itinéraire.",
  "Tes notes personnelles par cours (un champ texte par cours) restent sur ton ordinateur et apparaissent comme un petit repère sur le cours.",
];
root.UCA_TIPS = {
  all: TIPS,
  pick(exceptIndex) {
    let i = Math.floor(Math.random() * TIPS.length);
    if (TIPS.length > 1 && i === exceptIndex) i = (i + 1) % TIPS.length;
    return { index: i, text: TIPS[i] };
  },
};
})(typeof self !== "undefined" ? self : this);
