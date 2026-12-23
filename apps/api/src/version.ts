/** The commit this program was built from. The image carries it (deploy/trial/build.sh), so an installation can be matched with its test evidence. */
export const softwareVersion = process.env.QMS_COMMIT || 'unknown';
