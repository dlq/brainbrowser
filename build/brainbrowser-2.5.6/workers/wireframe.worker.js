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
(function(){"use strict";self.addEventListener("message",function(r){var s=r.data;var t,i;if(s.indices){t=e(s.indices);i=[t.indices.buffer]}else{t=n(s.positions,s.colors);i=[t.positions.buffer,t.colors.buffer]}self.postMessage(t,i)});function e(e){var n=new Uint32Array(e.length*2);var r,s,t;for(r=0,t=e.length;r<t;r+=3){s=r*2;n[s]=e[r];n[s+1]=e[r+1];n[s+2]=e[r+1];n[s+3]=e[r+2];n[s+4]=e[r+2];n[s+5]=e[r]}return{indices:n}}function n(e,n){var r=new Float32Array(e.length*2);var s=new Float32Array(n.length*2);var t,i,o,a,f;var l=e.length/3;for(t=0;t<l;t+=3){o=t*3;a=t*4;i=o*2;f=a*2;r[i]=e[o];r[i+1]=e[o+1];r[i+2]=e[o+2];r[i+3]=e[o+3];r[i+4]=e[o+4];r[i+5]=e[o+5];r[i+6]=e[o+3];r[i+7]=e[o+4];r[i+8]=e[o+5];r[i+9]=e[o+6];r[i+10]=e[o+7];r[i+11]=e[o+8];r[i+12]=e[o+6];r[i+13]=e[o+7];r[i+14]=e[o+8];r[i+15]=e[o];r[i+16]=e[o+1];r[i+17]=e[o+2];s[f]=n[a];s[f+1]=n[a+1];s[f+2]=n[a+2];s[f+3]=n[a+3];s[f+4]=n[a+4];s[f+5]=n[a+5];s[f+6]=n[a+6];s[f+7]=n[a+7];s[f+8]=n[a+4];s[f+9]=n[a+5];s[f+10]=n[a+6];s[f+11]=n[a+7];s[f+12]=n[a+8];s[f+13]=n[a+9];s[f+14]=n[a+10];s[f+15]=n[a+11];s[f+16]=n[a+8];s[f+17]=n[a+9];s[f+18]=n[a+10];s[f+19]=n[a+11];s[f+20]=n[a];s[f+21]=n[a+1];s[f+22]=n[a+2];s[f+23]=n[a+3]}return{positions:r,colors:s}}})();
