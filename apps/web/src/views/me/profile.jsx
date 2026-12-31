/** MY PROFILE (/app/me): one address and one name for everybody. A pupil's is his career; anyone else's is his own page. */
import { shownPersonaOf } from "../../lib/features.js";
import { PupilProfile } from "../family/pupil.jsx";
import { AdultProfile } from "./adult.jsx";

export function MyProfile({ role, name, onNav, onOpen }) {
  return shownPersonaOf(role) === "pupil" ? <PupilProfile role={role} onNav={onNav}/> : <AdultProfile role={role} name={name} onNav={onNav} onOpen={onOpen}/>;
}
