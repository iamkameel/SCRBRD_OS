import { T, clr } from "../../design/tokens.js";
import { LinkButton, Section, homeBody, signUpHref } from "./shared.jsx";

/**
 * Bring SCRBRD to your school (SCRBRD-142 §5.4, D11): straight after the
 * film (Kameel, 28 Dec 2026). A few sentences, the privacy promise, the way to
 * sign up and on to the ask that adds a school (auth/schoolAsk.jsx), and a
 * mailto as the quiet second. Nothing is collected by the page.
 *
 * Props
 *   appHref  the app; the button adds ?door=school. Default "/app".
 *   email  the address a school writes to (A8: Kameel names it; not a
 *          personal one). Without it the section keeps its words and its button,
 *          and shows no email link rather than one to nowhere.
 */
const PILOT = "This season SCRBRD is in a pilot with KwaZulu-Natal schools. We are looking for more schools that want to try it at the ground and in the pavilion. Sign up, then tell us your school's name and town. A person at SCRBRD reads every request and answers it.";
const PROMISE = "Nothing about a child is public unless a parent agrees. This page collects nothing; writing to us is an email.";
const SUBJECT = "Bring SCRBRD to our school";

export function Schools({ appHref = "/app", email }) {
  const href = email ? `mailto:${email}?subject=${encodeURIComponent(SUBJECT)}` : null;
  const p = { ...homeBody(), fontSize: "17px", color: T.content.secondary, lineHeight: 1.6 };
  return (
    <Section id="home-schools" cam="schools" className="cta-ring" kicker="For schools" label="Bring SCRBRD to your school"
      style={{ position: "relative", borderRadius: T.radius.xxl, border: `1px solid ${T.line.normal}`, padding: `${T.space.huge} ${T.space.xl}`, margin: `${T.space.xl} auto`,
        maxWidth: "min(1088px, calc(100% - 32px))", backgroundColor: T.surface.raised,
        backgroundImage: `radial-gradient(600px 300px at 90% 0%, ${clr(T.brand.lime, 0.14)}, transparent 70%), radial-gradient(500px 260px at 0% 100%, ${clr(T.brand.cyan, 0.1)}, transparent 70%)` }}>
      <div style={{ maxWidth: "640px" }}>
        <p style={p}>{PILOT}</p>
        <p style={{ ...p, margin: `${T.space.md} 0 ${T.space.xl}` }}>{PROMISE}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
          <LinkButton href={signUpHref(appHref, "school")} testId="home-schools-signup" solid signup>Sign up your school</LinkButton>
          {href && <LinkButton href={href} testId="home-schools-mail">Write to us</LinkButton>}
        </div>
      </div>
    </Section>
  );
}
