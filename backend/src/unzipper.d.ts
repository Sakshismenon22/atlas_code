declare module "unzipper" {
  export interface ZipEntry {
    path: string;
    type: "File" | "Directory";
    vars?: {
      uncompressedSize: number;
      externalAttributes?: number;
    };
    buffer(): Promise<Buffer>;
  }

  export interface CentralDirectory {
    files: ZipEntry[];
  }

  export const Open: {
    buffer(buffer: Buffer): Promise<CentralDirectory>;
  };

}
