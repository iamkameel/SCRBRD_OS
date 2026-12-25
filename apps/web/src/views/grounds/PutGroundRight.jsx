/**
 * A ground's name put right, and a ground retired or brought back (db/230;
 * Kameel, 25 Dec 2026), on the ground itself on Fields. Offered where this
 * person holds facility.manage at its school, as Add ground is; the ground's own
 * policy decides again.
 *
 * A corrected name tells nobody: every match and session on the ground reads it.
 * A ground with something still to come is not retired, and the server names what
 * is in the way.
 */
import { useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { useLive } from "../../lib/live.js";
import { GROUND_NAME_MAX, cleanGroundName, groundRefusal } from "../../lib/listing.js";
import { Btn, Card, Input } from "../../ui/primitives.jsx";

const row = { display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" };
const words = (e) => (e?.code === "not_permitted" ? "You can't change this school's grounds." : groundRefusal(e).replace("Nothing was added", "Nothing was changed"));
const say = () => ({ ...T.role.body, margin: "8px 0 0", overflowWrap: "anywhere" });

export function PutGroundRight({ ground, onDone }) {
  const [form, setForm] = useState(null);   // null | "name" | "retire"
  const [name, setName] = useState(ground.name);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const send = async (path, body, done) => {
    setBusy(true); setSaid("");
    try { await api(`/api/grounds/${ground.id}/${path}`, { method: "POST", body }); setForm(null); setSaid(done); onDone(body); }
    catch (e) { setSaid(words(e)); }
    finally { setBusy(false); }
  };
  const same = cleanGroundName(name) === ground.name;
  return (
    <div data-testid="put-ground-right" style={{ marginBottom: "8px" }}>
      {form === null && (
        <div style={row}>
          <Btn variant="ghost" data-testid="ground-name-open" onClick={() => { setName(ground.name); setSaid(""); setForm("name"); }}>Correct the name</Btn>
          <Btn variant="ghost" data-testid="ground-retire-open" onClick={() => { setSaid(""); setForm("retire"); }}>Retire this ground</Btn>
        </div>
      )}
      {form === "name" && (
        <div style={{ marginTop: "10px" }}>
          <Input label="The ground's name" value={name} maxLength={GROUND_NAME_MAX} onChange={setName}/>
          <div style={row}>
            <Btn data-testid="ground-name-save" disabled={busy || same || cleanGroundName(name).length < 2} onClick={() => send("name", { name: cleanGroundName(name) }, "Name corrected.")}>Save the name</Btn>
            <Btn variant="ghost" disabled={busy} onClick={() => { setForm(null); setSaid(""); }}>Leave it as it is</Btn>
          </div>
        </div>
      )}
      {form === "retire" && (
        <div role="group" aria-label="Are you sure?" style={{ marginTop: "10px" }}>
          <p style={{ ...say(), color: D.textPrimary, margin: 0 }}>Retire {ground.name}? Its past matches keep it, and nothing new can be put on it. Times it is offered for are withdrawn. You can bring it back.</p>
          <div style={row}>
            <Btn data-testid="ground-retire-yes" disabled={busy} onClick={() => send("retire", { retired: true }, "Retired.")}>Yes, retire it</Btn>
            <Btn variant="ghost" disabled={busy} onClick={() => { setForm(null); setSaid(""); }}>No, go back</Btn>
          </div>
        </div>
      )}
      <p role="status" data-testid="ground-said" style={{ ...say(), color: said === "Name corrected." ? D.textPrimary : textOn(D.amber), ...(said ? {} : { margin: 0 }) }}>{said}</p>
    </div>
  );
}

/** The ones out of use, for whoever may bring one back. Not drawn with none. */
export function RetiredGrounds({ role, nonce, onDone }) {
  const { rows } = useLive("grounds_retired", role, nonce);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  if (!rows.length) return null;
  const back = async (g) => {
    setBusy(true); setSaid("");
    try { await api(`/api/grounds/${g.id}/retire`, { method: "POST", body: { retired: false } }); onDone(); }
    catch (e) { setSaid(words(e)); }
    finally { setBusy(false); }
  };
  return (
    <Card sx={{ padding: "14px 16px", marginTop: "14px" }} data-testid="retired-grounds">
      <h3 style={{ ...T.role.body, fontWeight: 700, color: D.textPrimary, margin: 0 }}>Retired grounds</h3>
      {rows.map((g) => (
        <div key={g.id} style={{ ...row, alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ ...T.role.body, color: D.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>{g.name}</span>
          <Btn variant="ghost" data-testid={`ground-back-${g.id}`} disabled={busy} onClick={() => back(g)}>Bring it back</Btn>
        </div>
      ))}
      {said && <p role="alert" style={{ ...say(), color: textOn(D.rose) }}>{said}</p>}
    </Card>
  );
}
