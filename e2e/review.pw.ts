import {expect,test} from '@playwright/test'
test('画像の縮小、連打、内訳と5画面幅の確認',async({page},info)=>{
  await page.goto('/')
  const nav=(name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click()
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await nav('食品')
  await click('食品を新規作成')
  await page.getByLabel('食品名',{exact:true}).fill('長い名前のテスト食品'.repeat(5))
  await page.getByLabel('単位',{exact:true}).fill('1個')
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1200;c.height=600;return c.toDataURL().split(',')[1]})
  await page.locator('input[type=file]').setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await expect.poll(()=>page.locator('dialog img').evaluate((i:HTMLImageElement)=>[i.naturalWidth,i.naturalHeight])).toEqual([512,256])
  for(const input of await page.getByRole('spinbutton').all())await input.fill('6')
  await click('保存する')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await nav('記録')
  await page.locator('.stepper button').last().evaluate((b:HTMLButtonElement)=>{for(let i=0;i<15;i++)b.click()})
  await expect(page.locator('.stepper output')).toHaveText('15')
  await click('食事内訳を表示')
  await expect(page.locator('.meal-selected-value')).toContainText('全体の100%')
  await click('閉じる')
  for(const name of ['記録','分析','食品','設定']){
    await nav(name)
    if(name==='分析')await click('月間')
    for(const width of [320,375,390,393,430]){
      await page.setViewportSize({width,height:740})
      await page.emulateMedia({colorScheme:width===320?'dark':'light'})
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+width).toBe(true)
      if(width===320||width===393)await page.screenshot({path:info.outputPath(name+width+'.png'),fullPage:true})
    }
  }
})
