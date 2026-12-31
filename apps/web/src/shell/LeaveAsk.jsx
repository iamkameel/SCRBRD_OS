import { Btn, Modal } from "../ui/primitives.jsx";
import { keepWriting, leaveIt } from "../lib/steps.js";
import { D } from "../design/tokens.js";

/** Back, over words he wrote and has not sent: asked once, and he stays unless he says so (lib/steps.js). */
export function LeaveAsk() {
  return (
    <Modal title="You have not sent this yet" onClose={keepWriting} width="420px">
      <p data-testid="leave-ask" style={{ fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textPrimary, margin: "0 0 16px" }}>If you go back, what you wrote here is lost.</p>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <Btn data-testid="leave-stay" onClick={keepWriting}>Keep writing</Btn>
        <Btn variant="ghost" data-testid="leave-go" onClick={leaveIt}>Go back without it</Btn>
      </div>
    </Modal>
  );
}
