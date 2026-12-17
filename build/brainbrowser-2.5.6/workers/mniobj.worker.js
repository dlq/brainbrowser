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
(function(){"use strict";var e;var r;self.addEventListener("message",function(e){var r=e.data;var a=s(r.data,r.options)||{error:true,error_message:"Error parsing data."};var i={type:a.type,vertices:a.vertices,normals:a.normals,colors:a.colors,surface_properties:a.surface_properties,split:a.split,error:a.error,error_message:a.error_message};var t=[i.vertices.buffer,i.colors.buffer];if(i.normals){t.push(i.normals.buffer)}if(i.split){i.shapes=[{indices:a.left.indices},{indices:a.right.indices}];t.push(a.left.indices.buffer,a.right.indices.buffer)}else{i.shapes=[{indices:a.indices}];t.push(a.indices.buffer)}self.postMessage(i,t)});function s(s,p){e=s.trim().split(/\s+/).reverse();r=e.length-1;var u=p.split;var v={};var d=f();var y,m,g,_,F;var A,h;var w;var I,b;v.split=false;v.type=d==="P"?"polygon":d==="L"?"line":d;if(v.type==="polygon"){a(v);v.num_vertices=parseInt(f(),10);i(v);t(v);v.nitems=parseInt(f(),10)}else if(v.type==="line"){a(v);v.num_vertices=parseInt(f(),10);i(v);v.nitems=parseInt(f(),10)}else{v.error=true;v.error_message='Invalid MNI Object class: must be "polygon" or "line"';return}n(v);o(v);l(v);if(v.type==="polygon"){if(u){v.split=true;c(v)}}else if(v.type==="line"){w=[];A=v.indices;h=v.end_indices;F=v.nitems;I=b=0;for(y=0;y<F;y++){if(y===0){g=0}else{g=h[y-1]}_=h[y];I+=(_-g-1)*2}w=new Uint32Array(I);for(y=0;y<F;y++){if(y===0){g=0}else{g=h[y-1]}w[b++]=A[g];_=h[y];for(m=g+1;m<_-1;m++){w[b++]=A[m];w[b++]=A[m]}w[b++]=A[_-1]}v.indices=w}return v}function a(e){if(e.type==="polygon"){e.surface_properties={ambient:parseFloat(f()),diffuse:parseFloat(f()),specular_reflectance:parseFloat(f()),specular_scattering:parseFloat(f()),transparency:parseFloat(f())}}else if(e.type==="line"){e.surfaceProperties={width:f()}}}function i(e){var r=e.num_vertices*3;var s=new Float32Array(r);var a;for(a=0;a<r;a++){s[a]=parseFloat(f())}e.vertices=s}function t(e){var r=e.num_vertices*3;var s=new Float32Array(r);var a;for(a=0;a<r;a++){s[a]=parseFloat(f())}e.normals=s}function n(e){var r=parseInt(f(),10);var s;var a,i;if(r===0){s=new Float32Array(4);for(a=0;a<4;a++){s[a]=parseFloat(f())}}else if(r===1){i=e.num_polygons*4;s=new Float32Array(i);for(a=0;a<i;a++){s[a]=parseFloat(f())}}else if(r===2){i=e.num_vertices*4;s=new Float32Array(i);for(a=0;a<i;a++){s[a]=parseFloat(f())}}else{e.error=true;e.error_message="Invalid color flag: "+r}e.color_flag=r;e.colors=s}function o(e){var r=e.nitems;var s=new Uint32Array(r);var a;for(a=0;a<r;a++){s[a]=parseInt(f(),10)}e.end_indices=s}function l(e){var s=r+1;var a=new Uint32Array(s);var i;for(i=0;i<s;i++){a[i]=parseInt(f(),10)}e.indices=a}function c(e){var r=e.indices.length;e.left={indices:new Uint32Array(Array.prototype.slice.call(e.indices,0,r/2))};e.right={indices:new Uint32Array(Array.prototype.slice.call(e.indices,r/2))}}function f(){return e[r--]}})();
