import { copyFile, mkdir } from 'node:fs/promises'
import { DEFAULT_RESOURCES } from '../dist/resources.js'

const repository = new URL('../../../', import.meta.url)
const destination = new URL('../dist/docs/', import.meta.url)
for (const { relativePath } of DEFAULT_RESOURCES) {
  const target = new URL(relativePath, destination)
  await mkdir(new URL('.', target), { recursive: true })
  await copyFile(new URL(relativePath, repository), target)
}
