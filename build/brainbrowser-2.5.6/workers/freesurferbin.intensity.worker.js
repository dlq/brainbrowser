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
(function(){"use strict";self.addEventListener("message",function(e){var a;try{a=r(e.data.data)}catch(r){a={error:true,error_message:"Invalid FreeSurfer binary data."}}if(a.error){self.postMessage(a);return}self.postMessage(a,[a.values.buffer])});function r(r){var a=new DataView(r);var t=0;var n;var s,o;var u,i;var f;var v=e(a);t+=3;if(v!==16777215){return{error:true,error_message:"Unrecognized file format."}}s=a.getUint32(t);t+=8;o=a.getUint32(t);t+=4;if(o!==1){return{error:true,error_message:"Only one value per vertex supported. Number of values: "+o}}if(!s||s*4>a.byteLength-t){return{error:true,error_message:"Invalid FreeSurfer scalar length."}}n=new Float32Array(s);n[0]=u=i=a.getFloat32(t);t+=4;for(f=1;f<s;f++){n[f]=a.getFloat32(t);u=Math.min(u,n[f]);i=Math.max(i,n[f]);t+=4}return{values:n,min:u,max:i}}function e(r){var e=0;var a;for(a=0;a<3;a++){e+=r.getUint8(a)<<(3-a-1)*8}return e}})();
