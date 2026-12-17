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
(function(){"use strict";self.addEventListener("message",function(e){var o=r(JSON.parse(e.data.data));var s=o.result;var n=o.transfer;self.postMessage(s,n)});function r(r){var n={name:r.name,type:r.type,shapes:[]};var a=[];n.vertices=new Float32Array(e(r.vertices));a.push(n.vertices.buffer);r.colors=r.colors||r.color;if(r.colors){n.colors=e(r.colors);if(n.vertices.length===n.colors.length||n.colors.length===3){n.colors=o(n.colors)}else{n.colors=new Float32Array(n.colors)}a.push(n.colors.buffer)}if(r.normals){n.normals=new Float32Array(e(r.normals));a.push(n.normals.buffer)}if(r.shapes===undefined){r.shapes=[]}if(r.indices){r.shapes.push({indices:r.indices})}r.shapes.forEach(function(r){var o=new Uint32Array(e(r.indices));if(r.one_indexed){s(o)}a.push(o.buffer);r.color=r.color||r.colors;if(Array.isArray(r.color)&&r.color.length===3){r.color.push(1)}if(r.color){r.color=new Float32Array(r.color);a.push(r.color.buffer)}n.shapes.push({name:r.name,indices:o,color:r.color})});return{result:n,transfer:a}}function e(r,o){if(!Array.isArray(r)){return[r]}o=o||0;if(o===r.length){return[]}var s=[];var n,a;for(n=0,a=r.length;n<a;n++){s.push.apply(s,e(r[n]))}return s}function o(r){var e;var o,s,n;e=new Float32Array(r.length*4/3);o=s=0;n=r.length;while(o<n){e[s++]=r[o++];e[s++]=r[o++];e[s++]=r[o++];e[s++]=1}return e}function s(r){var e,o;for(e=0,o=r.length;e<o;e++){r[e]=r[e]-1}}})();
