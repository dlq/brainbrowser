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
(function(){"use strict";self.addEventListener("message",function(t){var r=e(t.data.data);var a=[r.vertices.buffer,r.shapes[0].indices.buffer];self.postMessage(r,a)});function e(e){var r=new DataView(e);var a=0;var n,i;var s,o;var f,g;var v=t(r);a+=3;if(v!==(-2&16777215)){return{error:true,error_message:"Only triangle meshes supported."}}while(r.getUint8(a)!==10||r.getUint8(a+1)!==10){a++}a+=2;i=r.getUint32(a);a+=4;o=r.getUint32(a)*3;a+=4;n=new Float32Array(i*3);s=new Uint32Array(o);for(f=0;f<i;f++){g=f*3;n[g]=r.getFloat32(a);a+=4;n[g+1]=r.getFloat32(a);a+=4;n[g+2]=r.getFloat32(a);a+=4}for(f=0;f<o;f++){s[f]=r.getUint32(a);a+=4}return{vertices:n,shapes:[{indices:s}]}}function t(e){var t=0;var r;for(r=0;r<3;r++){t+=e.getUint8(r)<<(3-r-1)*8}return t}})();
