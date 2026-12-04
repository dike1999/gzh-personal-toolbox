const userAgent = process.env.npm_config_user_agent || ''

if (!userAgent.startsWith('npm/')) {
  console.error('')
  console.error('[personal-toolbox] 本项目强制使用 npm，检测到非 npm 包管理器：', userAgent || 'unknown')
  console.error('[personal-toolbox] 请改用 npm 安装依赖，例如：npm install')
  console.error('')
  process.exit(1)
}
