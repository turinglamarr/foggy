import * as fs from "node:fs";
import * as path from "node:path";

export interface RawChunk {
  readonly docId: string;
  readonly title: string;
  readonly heading: string;
  readonly content: string;
}

interface ParsedSection {
  readonly heading: string;
  readonly level: number;
  readonly content: string;
}

interface ParserState {
  readonly sections: readonly ParsedSection[];
  readonly currentHeading: string;
  readonly currentLevel: number;
  readonly currentContent: readonly string[];
}

const CHUNK_SIZE = 500;
const CHUNK_OVERLAP = 100;

const extractTitle = (content: string): string => {
  const titleMatch = content.match(/^#\s+(.+)$/m);
  return titleMatch?.[1]?.trim() ?? "Untitled";
};

const flushSection = (state: ParserState): ParserState => {
  if (state.currentContent.length === 0) {
    return state;
  }
  const newSection: ParsedSection = {
    heading: state.currentHeading,
    level: state.currentLevel,
    content: state.currentContent.join("\n").trim(),
  };
  return {
    ...state,
    sections: [...state.sections, newSection],
    currentContent: [],
  };
};

const processLine = (state: ParserState, line: string): ParserState => {
  const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

  if (headingMatch !== null) {
    const flushed = flushSection(state);
    return {
      ...flushed,
      currentLevel: headingMatch[1]?.length ?? 1,
      currentHeading: headingMatch[2]?.trim() ?? "",
    };
  }

  return {
    ...state,
    currentContent: [...state.currentContent, line],
  };
};

const parseMarkdownSections = (content: string): readonly ParsedSection[] => {
  const lines = content.split("\n");
  const initialState: ParserState = {
    sections: [],
    currentHeading: "",
    currentLevel: 0,
    currentContent: [],
  };

  const finalState = lines.reduce(processLine, initialState);
  const flushedState = flushSection(finalState);
  return flushedState.sections;
};

const buildHeadingPath = (
  sections: readonly ParsedSection[],
  index: number
): string => {
  const targetSection = sections[index];
  if (targetSection === undefined) {
    return "";
  }

  const relevantSections = sections.slice(0, index + 1);
  const pathResult = relevantSections.reduceRight<{
    readonly parts: readonly string[];
    readonly currentLevel: number;
  }>(
    (acc, section, i) => {
      if (section.level < acc.currentLevel || i === index) {
        if (section.heading.length > 0) {
          return {
            parts: [section.heading, ...acc.parts],
            currentLevel: section.level,
          };
        }
      }
      return acc;
    },
    { parts: [], currentLevel: targetSection.level }
  );

  return pathResult.parts.join(" > ");
};

const chunkContent = (
  content: string,
  size: number,
  overlap: number
): readonly string[] => {
  if (content.length <= size) {
    return [content];
  }

  const generateChunks = (
    start: number,
    acc: readonly string[]
  ): readonly string[] => {
    if (start >= content.length - overlap) {
      return acc;
    }
    const end = Math.min(start + size, content.length);
    const chunk = content.slice(start, end);
    return generateChunks(end - overlap, [...acc, chunk]);
  };

  return generateChunks(0, []);
};

const generateDocId = (
  filePath: string,
  sectionIndex: number,
  chunkIndex: number
): string => {
  const baseName = path.basename(filePath, ".md");
  return `${baseName}-s${sectionIndex}-c${chunkIndex}`;
};

export const chunkMarkdownFile = (
  filePath: string,
  content: string
): readonly RawChunk[] => {
  const title = extractTitle(content);
  const sections = parseMarkdownSections(content);

  return sections.flatMap((section, sectionIndex) => {
    const headingPath = buildHeadingPath(sections, sectionIndex);
    const contentChunks = chunkContent(section.content, CHUNK_SIZE, CHUNK_OVERLAP);

    return contentChunks
      .map((chunkText, chunkIndex) => ({
        docId: generateDocId(filePath, sectionIndex, chunkIndex),
        title,
        heading: headingPath,
        content: chunkText,
      }))
      .filter((chunk) => chunk.content.trim().length > 0);
  });
};

export const loadRunbooksFromDirectory = (
  directory: string
): readonly RawChunk[] => {
  const files = fs.readdirSync(directory);
  const markdownFiles = files.filter((f) => f.endsWith(".md"));

  return markdownFiles.flatMap((file) => {
    const filePath = path.join(directory, file);
    const content = fs.readFileSync(filePath, "utf-8");
    return chunkMarkdownFile(filePath, content);
  });
};
