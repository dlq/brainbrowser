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
(function(){"use strict";self.addEventListener("message",function(e){var r;try{r=n(JSON.parse(e.data.data))}catch(e){self.postMessage({error:true,error_message:"Invalid JSON mesh."});return}self.postMessage(r.result,r.transfer)});function e(e,r){var n=e.flat(Infinity);var t,o;if(r){for(t=0;t<n.length;t+=3){if(n[t]==="_NaN_"&&n[t+1]==="_NaN_"&&n[t+2]==="_NaN_"){n.fill(0,t,t+3)}}}if(!n.length||n.length%3||!n.every(Number.isFinite)){throw new Error("Invalid mesh coordinates.")}o=new Float32Array(n);if(!o.every(Number.isFinite))throw new Error("Coordinate outside Float32 range.");return o}function r(e,r,n){var o=e.flat(Infinity);var i;if(o.length===3||!n&&o.length===3*r){i=t(o)}else if(o.length===4||o.length===4*r||o.length===4*n){i=new Float32Array(o)}else{throw new Error("Invalid colour count.")}if(!o.every(Number.isFinite)||!i.every(Number.isFinite))throw new Error("Invalid colour.");return i}function n(n){var t={name:n.name,type:n.type,shapes:[]};var o=[];t.vertices=e(n.vertices);o.push(t.vertices.buffer);n.colors=n.colors||n.color;if(n.colors){t.colors=r(n.colors,t.vertices.length/3);o.push(t.colors.buffer)}if(n.normals){t.normals=e(n.normals,true);if(t.normals.length!==t.vertices.length)throw new Error("Invalid normal count.");o.push(t.normals.buffer)}if(n.shapes===undefined){n.shapes=[]}if(n.indices){n.shapes.push({indices:n.indices,one_indexed:n.one_indexed})}n.shapes.forEach(function(e){var i=e.indices.flat(Infinity);var s=e.one_indexed?1:0;var l=n.type==="line"?2:3;var a,f;if(i.length%l)throw new Error("Incomplete mesh element.");for(a=0;a<i.length;a++){if(!Number.isSafeInteger(i[a])||i[a]<s||i[a]>=t.vertices.length/3+s){throw new Error("Invalid mesh index.")}i[a]-=s}f=new Uint32Array(i);o.push(f.buffer);e.color=e.color||e.colors;if(e.color){e.color=r(e.color,t.vertices.length/3,f.length);o.push(e.color.buffer)}t.shapes.push({name:e.name,indices:f,color:e.color})});return{result:t,transfer:o}}function t(e){var r;var n,t,o;r=new Float32Array(e.length*4/3);n=t=0;o=e.length;while(n<o){r[t++]=e[n++];r[t++]=e[n++];r[t++]=e[n++];r[t++]=1}return r}})();
