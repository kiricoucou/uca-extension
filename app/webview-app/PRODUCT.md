# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Users
Étudiants de l'Université Clermont Auvergne, sur leur téléphone, souvent entre deux cours et à une main. Ils veulent savoir tout de suite ce qui les attend aujourd'hui.

## Product Purpose
Application non officielle qui réunit l'emploi du temps, les notes, les absences, la messagerie et les services utiles de l'étudiant, avec ses propres identifiants UCA. Réussite : en ouvrant l'application, l'étudiant voit son prochain cours et ce qui a changé, sans chercher.

## Positioning
Les données restent sur le téléphone : aucun serveur propre à l'application, connexion directe aux services de l'université.

## Operating Context
Connexion CAS avec double authentification ; synchronisation avec Odin, ADE, Moodle et Zimbra ; sessions d'amis séparées ; notifications en arrière-plan ; widgets.

## Capabilities and Constraints
- APK Kotlin (vues XML) autour d'un agenda affiché dans une WebView ; Android 7 et plus.
- L'agenda et ses six designs ne font pas partie des écrans natifs.
- Aucun mot de passe enregistré, aucune collecte.

## Brand Commitments
- Nom : My UCA. Mention « non officielle, non affiliée à l'Université Clermont Auvergne ».
- Couleurs de l'application fixées (`res/values/colors.xml`) : thème sombre turquoise.
- Textes en français, tutoiement.

## Evidence on Hand
Code de l'application et captures des designs (`designs/*/previews/`). Aucun témoignage ni chiffre d'usage.

## Product Principles
1. Aujourd'hui d'abord : prochain cours et nouveautés avant les raccourcis.
2. Conventions Android connues plutôt qu'invention.
3. Une action se voit et se touche (48 dp au moins), une donnée se lit d'un coup d'œil.
4. Rien n'est inventé : un état vide ou une erreur se dit clairement.

## Accessibility & Inclusion
Cibles tactiles de 48 dp, libellés pour TalkBack, texte qui suit la taille système.
