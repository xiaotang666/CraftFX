// 与 version-groups.json（Rust 侧 GroupFile 序列化结果）保持一致
export interface VersionRange {
  min: string;
  max: string;
}

export interface Toolchain {
  java: number;
  gradle: string;
  gradleDistributionUrl: string;
  modDevGradle: string;
  neoForge: string;
  parchmentMinecraft: string;
  parchmentMappings: string;
  loaderVersionRange: string;
  minecraftVersionRange: string;
}

export interface MavenMirror {
  url: string;
  includeGroup?: string | null;
  comment: string;
}

export interface Group {
  id: string;
  loader: string;
  displayName: string;
  minecraftVersions: string[];
  versionRange: VersionRange;
  templatePath: string;
  commonTemplatePath: string;
  sourceSetPolicy: string;
  clientIsolation: string;
  deprecationStatus: string;
  deprecationNote: string;
  toolchain: Toolchain;
  mavenMirrors: MavenMirror[];
}

export interface GroupsFile {
  schemaVersion: number;
  effectTemplatesPath?: string;
  updatedAt?: string;
  groups: Group[];
}

export type ExportMode = "project" | "fragments";

export type EffectType = "ring" | "beam";

export interface RingParams {
  radius: number;
  color: [number, number, number];
  density: number;
  rotationSpeed: number;
  particleScale: number;
}

export interface BeamParams {
  offset: [number, number, number];
  yaw: number;
  pitch: number;
  length: number;
  width: number;
  color: [number, number, number];
  density: number;
  rotationSpeed: number;
}

export interface GeneratePayload {
  groupId: string;
  minecraftVersion: string;
  outputDir: string;
  mode: ExportMode;
  modId: string;
  modName: string;
  packageName: string;
  effectId: string;
  type: EffectType;
  params: RingParams | BeamParams;
  lifecycle: {
    mode: "follow" | "burst";
    lifetime: number;
  };
}

export interface GenerateReport {
  groupId: string;
  loader: string;
  minecraftVersion: string;
  outputDir: string;
  filesWritten: string[];
  warnings: string[];
}
