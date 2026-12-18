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
(function(){"use strict";self.addEventListener("message",function(e){var r;try{r=o(JSON.parse(e.data.data))}catch(e){self.postMessage({error:true,error_message:"Invalid JSON mesh."});return}self.postMessage(r.result,r.transfer)});function e(r,n){if(!Array.isArray(r))throw new Error("Expected a mesh array.");var o=0;for(var i=0;i<r.length;i++){if(Array.isArray(r[i])){if(o%n)throw new Error("Incomplete mesh row.");e(r[i],n)}else{o++}}if(o%n)throw new Error("Incomplete mesh row.")}function r(r,n){e(r,3);var o=r.flat(Infinity);var i,t;if(n){for(i=0;i<o.length;i+=3){if(o[i]==="_NaN_"&&o[i+1]==="_NaN_"&&o[i+2]==="_NaN_"){o.fill(0,i,i+3)}}}if(!o.length||!o.every(Number.isFinite)){throw new Error("Invalid mesh coordinates.")}t=new Float32Array(o);if(!t.every(Number.isFinite))throw new Error("Coordinate outside Float32 range.");return t}function n(r,n,o){var t=r.flat(Infinity);var s;if(t.length===3||!o&&t.length===3*n){e(r,3);s=i(t)}else if(t.length===4||t.length===4*n||t.length===4*o){e(r,4);s=new Float32Array(t)}else{throw new Error("Invalid colour count.")}if(!t.every(Number.isFinite)||!s.every(Number.isFinite))throw new Error("Invalid colour.");return s}function o(o){var i={name:o.name,type:o.type,shapes:[]};var t=[];i.vertices=r(o.vertices);t.push(i.vertices.buffer);o.colors=o.colors||o.color;if(o.colors){i.colors=n(o.colors,i.vertices.length/3);t.push(i.colors.buffer)}if(o.normals){i.normals=r(o.normals,true);if(i.normals.length!==i.vertices.length)throw new Error("Invalid normal count.");t.push(i.normals.buffer)}if(o.shapes===undefined){o.shapes=[]}if(o.indices){o.shapes.push({indices:o.indices,one_indexed:o.one_indexed})}o.shapes.forEach(function(r){if(![undefined,false,true,0,1].includes(r.one_indexed)){throw new Error("Invalid mesh index base.")}e(r.indices,o.type==="line"?2:3);var s=r.indices.flat(Infinity);var a=r.one_indexed?1:0;var l,f;for(l=0;l<s.length;l++){if(!Number.isSafeInteger(s[l])||s[l]<a||s[l]>=i.vertices.length/3+a){throw new Error("Invalid mesh index.")}s[l]-=a}f=new Uint32Array(s);t.push(f.buffer);r.color=r.color||r.colors;if(r.color){r.color=n(r.color,i.vertices.length/3,f.length);t.push(r.color.buffer)}i.shapes.push({name:r.name,indices:f,color:r.color})});return{result:i,transfer:t}}function i(e){var r;var n,o,i;r=new Float32Array(e.length*4/3);n=o=0;i=e.length;while(n<i){r[o++]=e[n++];r[o++]=e[n++];r[o++]=e[n++];r[o++]=1}return r}})();
