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
(function(){"use strict";self.addEventListener("message",function(r){var a=e(r.data.data);self.postMessage(a,[a.values.buffer])});function e(e){var a=new DataView(e);var t=0;var n;var o,s;var u,i;var v;var f=r(a);t+=3;if(f!==16777215){return{error:true,error_message:"Unrecognized file format."}}o=a.getUint32(t);t+=8;s=a.getUint32(t);t+=4;if(s!==1){return{error:true,error_message:"Only one value per vertex supported. Number of values: "+s}}n=new Float32Array(o);n[0]=u=i=a.getFloat32(t);t+=4;for(v=1;v<o;v++){n[v]=a.getFloat32(t);u=Math.min(u,n[v]);i=Math.max(i,n[v]);t+=4}return{values:n,min:u,max:i}}function r(e){var r=0;var a;for(a=0;a<3;a++){r+=e.getUint8(a)<<(3-a-1)*8}return r}})();
