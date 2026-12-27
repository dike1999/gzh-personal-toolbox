import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSafeFilename,
  cleanExtractedChineseName,
  extractProductNameFromText,
  extractProjectName,
} from '../src/pages/docRename/lib/text.ts'

test('项目名称不会把同行的产品名称一起抓进来', () => {
  const text = '项目名称：示例器械甲 产品名称：示例器械甲'
  assert.equal(extractProjectName(text), '示例器械甲')
  assert.equal(cleanExtractedChineseName(extractProjectName(text)), '示例器械甲')
})

test('产品名称不会带入同行的英文名称标签或重复名称', () => {
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙 产品名称（英文）：Sample Device'),
    '示例器械乙',
  )
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙 英文名称：Sample Device'),
    '示例器械乙',
  )
  assert.equal(
    extractProductNameFromText('产品名称：示例器械乙示例器械乙'),
    '示例器械乙',
  )
})

test('标签占位匹配会跳过并继续找真正的名称', () => {
  const text = '产品名称（英文）\n产品名称：示例器械乙'
  assert.equal(extractProductNameFromText(text), '示例器械乙')
  assert.equal(
    extractProductNameFromText('产品名称\n产品名称：示例器械乙'),
    '示例器械乙',
  )
  assert.equal(extractProjectName('项目名称：产品名称：示例器械乙'), null)
  assert.equal(extractProductNameFromText('产品名称：申请人：示例公司'), null)
})

test('中文名称清洗会去掉重复标签和完全重复的半段', () => {
  assert.equal(cleanExtractedChineseName('示例器械乙示例器械乙'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('示例器械乙产品名称英文'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('产品名称'), null)
  assert.equal(cleanExtractedChineseName('中文原文英文'), null)
})

test('正常产品名称和项目名称保持不变', () => {
  assert.equal(
    extractProductNameFromText('产品名称：示例器械甲\n申请人：示例公司'),
    '示例器械甲',
  )
  assert.equal(
    extractProjectName('项目名称：示例器械乙\n申请人：示例公司'),
    '示例器械乙',
  )
  assert.equal(cleanExtractedChineseName('示例器械乙'), '示例器械乙')
  assert.equal(cleanExtractedChineseName('示例器械甲'), '示例器械甲')
})

test('文件名相邻重复片段只保留一次', () => {
  assert.equal(buildSafeFilename(['受理通知书', '受理通知书'], '.pdf'), '受理通知书.pdf')
  assert.equal(
    buildSafeFilename(['注册证', '20261222', '国械注进20990000001', '示例器械乙'], '.pdf'),
    '注册证-20261222-国械注进20990000001-示例器械乙.pdf',
  )
})
