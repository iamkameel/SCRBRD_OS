/**
 * A button on one screen's empty page that opens a form on another: "Arrange a fixture" on the Calendar, "Add a
 * ground" on the Grounds list. The screen that holds the form opens it as it mounts. One shot, in memory.
 */
let asked = false;
export const askArrange = () => { asked = true; };
export const takeArrange = () => { const was = asked; asked = false; return was; };

let ground = false;
export const askAddGround = () => { ground = true; };
export const takeAddGround = () => { const was = ground; ground = false; return was; };
