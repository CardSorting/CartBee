import { execFileSync } from 'node:child_process'

for (const workspace of [
  '@noorm/broccolidb', 'broccoli-queue', '@cartbee/domain', '@cartbee/plugin-sdk',
  '@cartbee/payment-test', '@cartbee/core', '@cartbee/database', '@cartbee/queue', '@cartbee/api', '@cartbee/sdk'
]) {
  execFileSync('npm', ['run', 'build', `--workspace=${workspace}`], { stdio: 'inherit' })
}