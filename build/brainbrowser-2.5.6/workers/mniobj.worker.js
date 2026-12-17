/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011
* The Royal Institution for the Advancement of Learning
* McGill University
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU Affero General Public License as
* published by the Free Software Foundation, either version 3 of the
* License, or (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU Affero General Public License for more details.
*
* You should have received a copy of the GNU Affero General Public License
* along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/
/* BrainBrowser v2.5.6 · Tarek Sherif, Nicolas Kassis, Paul Mougel and contributors */
(function(){"use strict";self.addEventListener("message",function(e){try{var n=r(e.data.data,e.data.options||{});var a=[n.vertices.buffer,n.colors.buffer];if(n.normals)a.push(n.normals.buffer);n.shapes.forEach(function(r){a.push(r.indices.buffer)});self.postMessage(n,a)}catch(r){self.postMessage({error:true,error_message:r.message||"Invalid MNI OBJ data."})}});function r(r,n){var a=r.trim().split(/\s+/);var t=0;function i(){var r=Number(a[t++]);if(!Number.isFinite(r))throw new Error("Invalid MNI OBJ number.");return r}function o(r,e){var n=i();if(!Number.isSafeInteger(n)||n<r||n>e){throw new Error("Invalid MNI OBJ count or index.")}return n}function s(r){if(r>a.length-t)throw new Error("Truncated MNI OBJ data.");var e=new Float32Array(r);for(var n=0;n<r;n++){e[n]=i();if(!Number.isFinite(e[n]))throw new Error("MNI OBJ number out of range.")}return e}var f=a[t++];var c=f==="P"||f==="polygon";if(!c&&f!=="L"&&f!=="line"){throw new Error("Expected an MNI polygon or line object.")}var v=c?{ambient:i(),diffuse:i(),specular_reflectance:i(),specular_scattering:i(),transparency:i()}:{width:i()};var l=o(1,a.length-t);var u=s(l*3);var w=c?s(l*3):undefined;var d=o(1,a.length-t);var p=o(0,2);var h=s(4*[1,d,l][p]);var g=a.length-t-d;if(g<d*(c?3:2))throw new Error("Incomplete MNI OBJ indices.");var I=new Uint32Array(d);var m=0,E,N;for(E=0;E<d;E++){var M=o(m+(c?3:2),g);if(c&&M!==m+3)throw new Error("Expected MNI OBJ triangles.");I[E]=M;m=M}if(m!==g)throw new Error("Incorrect MNI OBJ index count.");var b=new Uint32Array(g);for(E=0;E<g;E++)b[E]=o(0,l-1);if(p===1)h=e(h,I,b,l);if(!c){var y=new Uint32Array(2*(g-d));var B=0;m=0;for(E=0;E<d;E++){for(N=m+1;N<I[E];N++){y[B++]=b[N-1];y[B++]=b[N]}m=I[E]}b=y}var J=c&&!!n.split;if(J&&d%2)throw new Error("Expected two equal groups of MNI OBJ triangles.");return{type:c?"polygon":"line",surface_properties:v,vertices:u,normals:w,colors:h,split:J,shapes:J?[{indices:b.slice(0,g/2)},{indices:b.slice(g/2)}]:[{indices:b}]}}function e(r,e,n,a){var t=new Float32Array(a*4);var i=new Uint8Array(a);var o=0;for(var s=0;s<e.length;s++){while(o<e[s]){var f=n[o++];for(var c=0;c<4;c++){var v=r[4*s+c];var l=4*f+c;if(i[f]&&t[l]!==v){throw new Error("Conflicting per-item colours at a shared MNI OBJ vertex.")}t[l]=v}i[f]=1}}return t}})();
