// SPDX-License-Identifier: AGPL-3.0-or-later
import { french } from "./french.mjs";
import { frErrors } from "./error-fr.mjs";
import type { ViewerMessages } from "./language.mjs";

export { enCA } from "./language.mjs";
export const frCA: ViewerMessages = Object.freeze({ ...french, ...frErrors });
