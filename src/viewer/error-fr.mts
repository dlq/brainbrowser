// SPDX-License-Identifier: AGPL-3.0-or-later
import type { enErrors } from "./error-en.mjs";

export const frErrors = {
  errorInvalidOptions:
    "Les options de chargement sont incompatibles. Vérifiez le format du fichier, la compression et le mode de chargement.",
  errorInputLimit:
    "Les limites configurées empêchent la lecture de l’image. Essayez une image plus petite ou vérifiez les limites en octets.",
  errorImageRead:
    "Impossible de lire l’image. Vérifiez que le fichier est complet et respecte le format et les limites en octets.",
  errorLoad: "Impossible d’ouvrir ou d’afficher l’image. Rouvrez-la avant de prendre une mesure.",
  errorPlayback: "La lecture s’est arrêtée. Sélectionnez une image et réessayez.",
  errorVolume: "La vue 3D est indisponible. Utilisez les coupes ou rouvrez l’image."
} satisfies typeof enErrors;
