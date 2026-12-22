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

const CHUNK_SIZE = 500;
const CHUNK_OVERLAP = 100;

const extractTitle = (content: string): string => {
  const titleMatch = content.match(/^#\s+(.+)$/m);
  return titleMatch?.[1]?.trim() ?? "Untitled";
};

const parseMarkdownSections = (content: string): readonly ParsedSection[] => {
  const lines = content.split("\n");
  const sections: ParsedSection[] = [];
  let currentHeading = "";
  let currentLevel = 0;
  let currentContent: string[] = [];

  const flushSection = (): void => {
    if (currentContent.length > 0) {
      sections.push({
        heading: currentHeading,
        level: currentLevel,
        content: currentContent.join("\n").trim(),
      });
      currentContent = [];
    }
  };

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch !== null) {
      flushSection();
      currentLevel = headingMatch[1]?.length ?? 1;
      currentHeading = headingMatch[2]?.trim() ?? "";
    } else {
      currentContent.push(line);
    }
  }

  flushSection();

  return sections;
};

const buildHeadingPath = (
  sections: readonly ParsedSection[],
  index: number
): string => {
  const targetSection = sections[index];
  if (targetSection === undefined) {
    return "";
  }

  const pathParts: string[] = [];
  let currentLevel = targetSection.level;

  for (let i = index; i >= 0; i--) {
    const section = sections[i];
    if (section === undefined) continue;

    if (section.level < currentLevel || i === index) {
      if (section.heading.length > 0) {
        pathParts.unshift(section.heading);
      }
      currentLevel = section.level;
    }
  }

  return pathParts.join(" > ");
};

const chunkContent = (
  content: string,
  size: number,
  overlap: number
): readonly string[] => {
  if (content.length <= size) {
    return [content];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < content.length) {
    const end = Math.min(start + size, content.length);
    chunks.push(content.slice(start, end));
    start = end - overlap;

    if (start >= content.length - overlap) {
      break;
    }
  }

  return chunks;
};

const generateDocId = (filePath: string, sectionIndex: number, chunkIndex: number): string => {
  const baseName = path.basename(filePath, ".md");
  return `${baseName}-s${sectionIndex}-c${chunkIndex}`;
};

export const chunkMarkdownFile = (
  filePath: string,
  content: string
): readonly RawChunk[] => {
  const title = extractTitle(content);
  const sections = parseMarkdownSections(content);

  const chunks: RawChunk[] = [];

  sections.forEach((section, sectionIndex) => {
    const headingPath = buildHeadingPath(sections, sectionIndex);
    const contentChunks = chunkContent(section.content, CHUNK_SIZE, CHUNK_OVERLAP);

    contentChunks.forEach((chunkContent, chunkIndex) => {
      if (chunkContent.trim().length > 0) {
        chunks.push({
          docId: generateDocId(filePath, sectionIndex, chunkIndex),
          title,
          heading: headingPath,
          content: chunkContent,
        });
      }
    });
  });

  return chunks;
};

export const loadRunbooksFromDirectory = (
  directory: string
): readonly RawChunk[] => {
  const files = fs.readdirSync(directory);
  const markdownFiles = files.filter((f) => f.endsWith(".md"));

  const allChunks: RawChunk[] = [];

  for (const file of markdownFiles) {
    const filePath = path.join(directory, file);
    const content = fs.readFileSync(filePath, "utf-8");
    const chunks = chunkMarkdownFile(filePath, content);
    allChunks.push(...chunks);
  }

  return allChunks;
};
