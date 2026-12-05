import React from 'react';
import {
  ENGLISH_CAPTION_FONT,
  hasLatinLetters,
  splitDualScriptTokens,
} from '../utils/englishFontHelper';

interface DualScriptTextProps {
  text: string;
  bengaliFont?: string;
  englishFont?: string;
}

export const DualScriptText: React.FC<DualScriptTextProps> = ({
  text,
  bengaliFont,
  englishFont = ENGLISH_CAPTION_FONT,
}) => {
  if (!text) {
    return null;
  }
  if (!hasLatinLetters(text)) {
    return bengaliFont ? (
      <span style={{ fontFamily: `"${bengaliFont}", sans-serif` }}>{text}</span>
    ) : (
      <>{text}</>
    );
  }

  const segments = splitDualScriptTokens(text);
  if (segments.length === 1 && segments[0].isEnglish) {
    return (
      <span style={{ fontFamily: `"${englishFont}", sans-serif` }}>
        {segments[0].text}
      </span>
    );
  }

  return (
    <>
      {segments.map((seg, idx) =>
        seg.isEnglish ? (
          <span
            key={idx}
            style={{ fontFamily: `"${englishFont}", sans-serif` }}
          >
            {seg.text}
          </span>
        ) : bengaliFont ? (
          <span
            key={idx}
            style={{ fontFamily: `"${bengaliFont}", sans-serif` }}
          >
            {seg.text}
          </span>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};
