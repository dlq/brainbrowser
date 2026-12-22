// SPDX-License-Identifier: AGPL-3.0-or-later
import type { english } from "./english.mjs";

export const french = Object.freeze({
  seconds: "{value} s",
  volumeSlices: "Coupes du volume",
  lightbox: "Mosaïque",
  lightboxTile: "Mosaïque, coupe {index} sur {count}.",
  axialCaption: "axiale {slice}",
  coronalCaption: "coronale {slice}",
  sagittalCaption: "sagittale {slice}",
  storedCaption: "Axe de stockage {axis}, coupe {slice}",
  axialSlice: "Coupe axiale {slice}.",
  coronalSlice: "Coupe coronale {slice}.",
  sagittalSlice: "Coupe sagittale {slice}.",
  storedSlice: "Axe de stockage {axis}, coupe {slice}.",
  orientation: "À gauche {left}, à droite {right}, en haut {top}, en bas {bottom}.",
  sliceInstructions:
    "Les flèches déplacent le réticule dans la coupe. Page préc. et Page suiv. changent de coupe. Début et Fin affichent la première et la dernière coupe.",
  lightboxInstructions: "Entrée ou Espace sélectionne cette coupe.",
  storedVoxel: "Voxel de stockage {coordinates}. Indice de l’image {frame}. Valeur {value}.",
  overlayVoxel: "Indice de l’image superposée {frame}. Valeur {value}.",
  outsideImage: "En dehors de l’image.",
  unavailable: "indisponible",
  waitingForFrame: "En attente de l’image de la série",
  volume: "Volume 3D",
  volumeControls:
    "Les flèches font pivoter le volume. Les touches plus et moins règlent le zoom. Entrée ou Espace active la visée.",
  aiming:
    "Les flèches déplacent la cible d’un pixel. Maintenez Maj pour avancer plus vite. Début recentre la cible. Entrée ou Espace sélectionne le point. Échap annule la visée.",
  target: "Colonne {column} sur {width}, ligne {row} sur {height}.",
  camera: "Lacet {yaw} degrés, tangage {pitch} degrés, zoom {zoom} %.",
  noCutaway: "Volume entier.",
  cutaway: "Octant retiré, {side}, {front}, {height}.",
  nativeCutaway: "Octant retiré selon les coupes natives, {side}, {front}, {height}.",
  right: "droit",
  left: "gauche",
  anterior: "antérieur",
  posterior: "postérieur",
  superior: "supérieur",
  inferior: "inférieur",
  selectionUnchanged: "Sélection inchangée. Réessayez lorsque les coupes seront de nouveau visibles.",
  noVisibleSample: "Aucun échantillon visible."
} satisfies Record<keyof typeof english, string>);
