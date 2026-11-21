import type { CSSProperties } from "react";
import "./rolling-label.css";

type RollingLabelProps = {
  text: string;
};

/**
 * Button text that rolls letter by letter (left to right, tilted) when its
 * parent `.ks-roll-trigger` is hovered or focused. Screen readers get the
 * plain text; the animated letters are hidden from them.
 */
export default function RollingLabel({ text }: RollingLabelProps) {
  return (
    <span className="ks-roll">
      <span className="ks-roll-sr">{text}</span>
      <span className="ks-roll-letters" aria-hidden="true">
        {Array.from(text).map((char, index) => {
          const letter = char === " " ? " " : char;
          return (
            <span
              key={index}
              className="ks-roll-letter"
              style={{ "--i": index } as CSSProperties}
            >
              <span>{letter}</span>
              <span>{letter}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
