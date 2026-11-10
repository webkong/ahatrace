import { z } from 'zod';
import { projectSchema } from '../src/core/project';
import { writeAtomic } from '../src/node/files';

const schema = z.toJSONSchema(projectSchema, { target: 'draft-2020-12' });
await writeAtomic(
  'docs/ahatrace.schema.json',
  JSON.stringify(
    {
      ...schema,
      title: 'AhaTrace（知因）项目材料 v1',
      description: '结构校验；引用完整性、题目答案和前置循环另由 validateProject 校验。',
    },
    null,
    2,
  ) + '\n',
);
console.log('已生成 docs/ahatrace.schema.json');
