/** Opening My profile at "About me" (his health, his record, his consents) rather than at its top: asked for by whoever sends him there, taken once. */
let about = false;
export const askAbout = () => { about = true; };
export const takeAbout = () => { const was = about; about = false; return was; };
