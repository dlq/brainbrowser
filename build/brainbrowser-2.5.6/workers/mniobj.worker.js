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
(function(){"use strict";self.addEventListener("message",function(e){try{var n=r(e.data.data,e.data.options||{});var t=[n.vertices.buffer,n.colors.buffer];if(n.normals)t.push(n.normals.buffer);n.shapes.forEach(function(r){t.push(r.indices.buffer)});self.postMessage(n,t)}catch(r){self.postMessage({error:true,error_message:r.message||"Invalid MNI OBJ data."})}});function r(r,n){if(typeof r!=="string")throw new Error("Invalid MNI OBJ data.");var t=/\S+/g;var a=0;while(t.test(r))a++;function i(){if(!a)throw new Error("Truncated MNI OBJ data.");a--;return t.exec(r)[0]}function o(r){var e=i();if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(e)){throw new Error("Invalid MNI OBJ number.")}if(r&&/[.eE]/.test(e)){var n=e.split(/[eE]/);var t=(n[0].split(".")[1]||"").length-Number(n[1]||0);if(t>0&&/[1-9]/.test(n[0].replace(".","").slice(-t))){throw new Error("Invalid MNI OBJ count or index.")}}var a=+e;if(!r&&!Number.isFinite(a))throw new Error("Invalid MNI OBJ number.");return a}function s(r,e){var n=o(true);if(!Number.isSafeInteger(n)||n<r||n>e){throw new Error("Invalid MNI OBJ count or index.")}return n}function f(r){if(r>a)throw new Error("Truncated MNI OBJ data.");var e=new Float32Array(r);for(var n=0;n<r;n++){e[n]=o();if(!Number.isFinite(e[n]))throw new Error("MNI OBJ number out of range.")}return e}var c=i();var v=c==="P"||c==="polygon";if(!v&&c!=="L"&&c!=="line"){throw new Error("Expected an MNI polygon or line object.")}var u=v?{ambient:o(),diffuse:o(),specular_reflectance:o(),specular_scattering:o(),transparency:o()}:{width:o()};var l=s(1,a);var w=f(l*3);var d=v?f(l*3):undefined;var p=s(1,a);var h=s(0,2);var I=f(4*[1,p,l][h]);var E=a-p;if(E<p*(v?3:2))throw new Error("Incomplete MNI OBJ indices.");var g=new Uint32Array(p);var N=0,M,m;for(M=0;M<p;M++){var B=s(N+(v?3:2),E);if(v&&B!==N+3)throw new Error("Expected MNI OBJ triangles.");g[M]=B;N=B}if(N!==E)throw new Error("Incorrect MNI OBJ index count.");var J=new Uint32Array(E);for(M=0;M<E;M++)J[M]=s(0,l-1);if(h===1)I=e(I,g,J,l);if(!v){var O=new Uint32Array(2*(E-p));var b=0;N=0;for(M=0;M<p;M++){for(m=N+1;m<g[M];m++){O[b++]=J[m-1];O[b++]=J[m]}N=g[M]}J=O}var y=v&&!!n.split;if(y&&p%2)throw new Error("Expected two equal groups of MNI OBJ triangles.");return{type:v?"polygon":"line",surface_properties:u,vertices:w,normals:d,colors:I,split:y,shapes:y?[{indices:J.slice(0,E/2)},{indices:J.slice(E/2)}]:[{indices:J}]}}function e(r,e,n,t){var a=new Float32Array(t*4);var i=new Uint8Array(t);var o=0;for(var s=0;s<e.length;s++){while(o<e[s]){var f=n[o++];for(var c=0;c<4;c++){var v=r[4*s+c];var u=4*f+c;if(i[f]&&a[u]!==v){throw new Error("Conflicting per-item colours at a shared MNI OBJ vertex.")}a[u]=v}i[f]=1}}return a}})();
