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
(function(){"use strict";self.addEventListener("message",function(a){var r=a.data;importScripts(r.url+"gifti-reader.js");var s=e(r.data)||{error:true,error_message:"Error parsing data."};var t=[];if(s.vertices&&s.shapes[0].indices){t.push(s.vertices.buffer,s.shapes[0].indices.buffer);self.postMessage(s,t)}else{t.push(s.values.buffer);self.postMessage(s,t)}});function e(e){var a={};var r=gifti.parse(e);var s=r.getNumPoints();var t=r.getNumTriangles();if(t>0&&s>0){a.type="polygon";a.vertices=r.getPointsDataArray().getData();a.shapes=[{indices:r.getTrianglesDataArray().getData()}]}else if(r.dataArrays.length>0){var i=r.dataArrays[0].getData();var n,f;var g;var l=i.length;n=+Number.MAX_VALUE;f=-Number.MAX_VALUE;for(g=0;g<l;g++){n=Math.min(n,i[g]);f=Math.max(f,i[g])}a.values=i;a.min=n;a.max=f;var u="";Object.keys(r.labelTable).forEach(function(e){var a=r.labelTable[e];u+=a.key+" ";u+=a.r+" ";u+=a.g+" ";u+=a.b+" ";u+=a.a+"\n"});if(u.length>0){a.colors=u}}return a}})();
