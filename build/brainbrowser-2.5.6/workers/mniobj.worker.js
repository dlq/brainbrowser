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
(function(){"use strict";self.addEventListener("message",function(e){try{var n=r(e.data.data,e.data.options||{});var t=[n.vertices.buffer,n.colors.buffer];if(n.normals)t.push(n.normals.buffer);n.shapes.forEach(function(r){t.push(r.indices.buffer)});self.postMessage(n,t)}catch(r){self.postMessage({error:true,error_message:r.message||"Invalid MNI OBJ data."})}});function r(r,n){if(typeof r!=="string")throw new Error("Invalid MNI OBJ data.");var t=/\S+/g;var a=0;while(t.test(r))a++;function i(){if(!a)throw new Error("Truncated MNI OBJ data.");a--;return t.exec(r)[0]}function o(r){var e=i();if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(e)){throw new Error("Invalid MNI OBJ number.")}if(r&&/[.eE]/.test(e)){var n=e.split(/[eE]/);var t=(n[0].split(".")[1]||"").length-Number(n[1]||0);if(t>0&&/[1-9]/.test(n[0].replace(".","").slice(-t))){throw new Error("Invalid MNI OBJ count or index.")}}var a=+e;if(!r&&!Number.isFinite(a))throw new Error("Invalid MNI OBJ number.");return a}function s(r,e){var n=o(true);if(!Number.isSafeInteger(n)||n<r||n>e){throw new Error("Invalid MNI OBJ count or index.")}return n}function f(r){if(r>a)throw new Error("Truncated MNI OBJ data.");var e=new Float32Array(r);for(var n=0;n<r;n++){e[n]=o();if(!Number.isFinite(e[n]))throw new Error("MNI OBJ number out of range.")}return e}var c=i();var l=c==="P"||c==="polygon";if(!l&&c!=="L"&&c!=="line"){throw new Error("Expected an MNI polygon or line object.")}var u=l?{ambient:o(),diffuse:o(),specular_reflectance:o(),specular_scattering:o(),transparency:o()}:{width:o()};var v=s(1,a);var w=f(v*3);var d=l?f(v*3):undefined;var p=s(1,a);var h=s(0,2);var I=f(4*[1,p,v][h]);var E=a-p;if(E<p*(l?3:2))throw new Error("Incomplete MNI OBJ indices.");var g=new Uint32Array(p);var N=0,y,M;for(y=0;y<p;y++){var m=s(N+(l?3:2),E);if(l&&m!==N+3)throw new Error("Expected MNI OBJ triangles.");g[y]=m;N=m}if(N!==E)throw new Error("Incorrect MNI OBJ index count.");var b=new Uint32Array(E);for(y=0;y<E;y++)b[y]=s(0,v-1);var B,J;if(h===1){B=I;I=e(I,g,b,v,!l)}if(!l){var O=new Uint32Array(2*(E-p));if(!I)J=new Float32Array(O.length*4);var x=0;N=0;for(y=0;y<p;y++){for(M=N+1;M<g[y];M++){if(J){J.set(B.subarray(y*4,y*4+4),x*4);J.set(B.subarray(y*4,y*4+4),(x+1)*4)}O[x++]=b[M-1];O[x++]=b[M]}N=g[y]}b=O;if(J)I=new Float32Array([.7,.7,.7,1])}var A=l&&!!n.split;if(A&&p%2)throw new Error("Expected two equal groups of MNI OBJ triangles.");return{type:l?"polygon":"line",surface_properties:u,vertices:w,normals:d,colors:I,split:A,shapes:A?[{indices:b.slice(0,E/2)},{indices:b.slice(E/2)}]:[J?{indices:b,color:J}:{indices:b}]}}function e(r,e,n,t,a){var i=new Float32Array(t*4);var o=new Uint8Array(t);var s=0;for(var f=0;f<e.length;f++){while(s<e[f]){var c=n[s++];for(var l=0;l<4;l++){var u=r[4*f+l];var v=4*c+l;if(o[c]&&i[v]!==u){if(a)return null;throw new Error("Conflicting per-item colours at a shared MNI OBJ vertex.")}i[v]=u}o[c]=1}}return i}})();
