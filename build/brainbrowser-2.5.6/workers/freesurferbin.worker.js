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
(function(){"use strict";self.addEventListener("message",function(r){var t;try{t=e(r.data.data)}catch(e){t={error:true,error_message:"Invalid FreeSurfer binary data."}}if(t.error){self.postMessage(t);return}var a=[t.vertices.buffer,t.shapes[0].indices.buffer];self.postMessage(t,a)});function e(e){var t=new DataView(e);var a=0;var i,n;var s,u;var o,f;var g=r(t);a+=3;if(g!==(-2&16777215)){return{error:true,error_message:"Only triangle meshes supported."}}while(t.getUint8(a)!==10||t.getUint8(a+1)!==10){a++}a+=2;n=t.getUint32(a);a+=4;u=t.getUint32(a)*3;a+=4;if(!n||!u||n*12+u*4>t.byteLength-a){return{error:true,error_message:"Invalid FreeSurfer mesh length."}}i=new Float32Array(n*3);s=new Uint32Array(u);for(o=0;o<n;o++){f=o*3;i[f]=t.getFloat32(a);a+=4;i[f+1]=t.getFloat32(a);a+=4;i[f+2]=t.getFloat32(a);if(!Number.isFinite(i[f])||!Number.isFinite(i[f+1])||!Number.isFinite(i[f+2])){return{error:true,error_message:"Invalid FreeSurfer vertex."}}a+=4}for(o=0;o<u;o++){s[o]=t.getUint32(a);if(s[o]>=n){return{error:true,error_message:"Invalid FreeSurfer triangle index."}}a+=4}return{vertices:i,shapes:[{indices:s}]}}function r(e){var r=0;var t;for(t=0;t<3;t++){r+=e.getUint8(t)<<(3-t-1)*8}return r}})();
