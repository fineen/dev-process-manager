import { app, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'

type TrayDeps = {
  showWindow: () => void
  startAll: () => void
  stopAll: () => void
  quit: () => void
  getRunningCount: () => number
}

export type TrayHandle = {
  tray: Tray
  refresh: () => void
}

export function createTray(deps: TrayDeps): TrayHandle {
  const iconPath = join(app.getAppPath(), 'build', 'trayTemplate.png')
  let image = nativeImage.createFromPath(iconPath)
  if (image.isEmpty()) {
    image = nativeImage.createEmpty()
  } else {
    image = image.resize({ width: 18, height: 18 })
    image.setTemplateImage(true)
  }

  const tray = new Tray(image)
  tray.setToolTip('开发进程管理器')

  const refresh = (): void => {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `运行中 ${deps.getRunningCount()} 个进程`, enabled: false },
        { type: 'separator' },
        { label: '显示主窗口', click: deps.showWindow },
        { label: '全部启动', click: deps.startAll },
        { label: '全部停止', click: deps.stopAll },
        { type: 'separator' },
        { label: '退出', click: deps.quit }
      ])
    )
  }

  tray.on('click', deps.showWindow)
  refresh()
  return { tray, refresh }
}
